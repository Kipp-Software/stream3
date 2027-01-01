import { and, asc, eq, sql } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase as Db } from "drizzle-orm/effect-sqlite-node";
import * as Effect from "effect/Effect";
import type {
  AutomationPointsOperation,
  AutomationRuntimeFields,
} from "@stream3/contracts";
import {
  workflow,
  type DatabaseConnection,
  type Workflow,
} from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import { audienceRecipients } from "./audience-query.ts";
import {
  managedAuthority,
  makeManagedWorker,
  type WorkOrigin,
} from "./managed-work.ts";
import {
  payoutJobs as jobs,
  payoutPages as pages,
  pointsDefinitions as definitions,
} from "./points-schema.ts";
import {
  cutoffOperator,
  fingerprint,
  integer,
  receiptId,
} from "./points-rules.ts";
import {
  pointsPage,
  payoutPrefix,
  pageSize,
  requireReceiptCapacity,
} from "./points-page.ts";

type Job = typeof jobs.$inferSelect;
type Plan = Extract<
  AutomationPointsOperation,
  { type: "award-audience" | "award-cutoff" }
>;
type Payout = Extract<AutomationPointsOperation, { jobId: string }>;
export const isPayout = (op: AutomationPointsOperation): op is Payout =>
  "jobId" in op;
export type PayoutSubmit = (
  op: Payout,
  automationId: string,
  parentId?: string,
) => Workflow<AutomationRuntimeFields>;

const progress = (row: Job) => {
  const {
    definition,
    platform,
    jobId,
    amount,
    useMultipliers,
    asOf,
    total,
    applied,
    plannedPoints,
    appliedPoints,
    conflicts,
    status,
    preview,
    transactionId,
    failure,
  } = row;
  return {
    definition,
    platform,
    jobId,
    amount,
    useMultipliers,
    asOf,
    total,
    applied,
    plannedPoints,
    appliedPoints,
    conflicts,
    status,
    preview,
    transactionId,
    failure,
  };
};
const nextTurn = sql`(select coalesce(max(turn),0)+1 from points_payout_jobs where status='running')`;
const findDefinition = (db: Db, name: string) =>
  workflow(
    Effect.gen(function* () {
      const row = yield* db
        .select()
        .from(definitions)
        .where(eq(definitions.name, name))
        .get();
      if (!row)
        throw new RequestError(
          "Create this points definition before starting a payout.",
          404,
        );
      return row;
    }),
  );
const selection = (db: Db, op: Plan, now: number) =>
  workflow(
    Effect.gen(function* () {
      if (op.type === "award-audience")
        return yield* audienceRecipients(db, op, now);
      const users = yield* db.all<{
        userId: string;
      }>(sql`select user_id userId from points_balances
     where definition=${op.definition} and platform=${op.platform}
     and balance ${cutoffOperator[op.comparison]} ${integer(op.cutoff)}
     order by balance desc,user_id limit 10001`);
      return { users, asOf: now };
    }),
  );

type FrozenPage = Pick<
  typeof pages.$inferSelect,
  "recipients" | "start" | "transactionId"
>;

function quotePages(
  db: Db,
  ledger: typeof definitions.$inferSelect,
  plan: Pick<
    Job,
    | "definition"
    | "platform"
    | "amount"
    | "useMultipliers"
    | "request"
    | "asOf"
    | "conflicts"
    | "appliedPoints"
  >,
  membership: FrozenPage[],
) {
  return workflow(
    Effect.gen(function* () {
      const {
        definition,
        platform,
        amount,
        useMultipliers,
        request,
        asOf,
        conflicts,
        appliedPoints,
      } = plan;
      const frozen = [];
      let planned = BigInt(appliedPoints);
      for (const page of membership) {
        const quote = yield* pointsPage(
          db,
          ledger,
          {
            type: "preview-bulk",
            definition,
            platform,
            userIds: page.recipients,
            transactionId: page.transactionId,
            useMultipliers,
            amount: String(amount),
          },
          "managed",
        );
        for (const change of quote.changes) planned += BigInt(change.amount);
        frozen.push({ ...page, preview: quote.preview });
      }
      const preview = fingerprint([
        request,
        ledger.revision,
        asOf,
        conflicts,
        ...frozen.map((p) => p.preview),
      ]);
      return { frozen, plannedPoints: String(planned), preview };
    }),
  );
}

// A conflict keeps the unresolved recipients and original transaction IDs.
// Reprice only those pages. No additional viewer can join and no completed
// page can be re-enrolled. A fresh token fences old approval requests.
function reviewRemaining(db: Db, row: Job) {
  return workflow(
    Effect.gen(function* () {
      if (row.status !== "conflict")
        throw new RequestError(
          "Only a payout stopped by a conflict can be reviewed again.",
          409,
        );
      const ledger = yield* findDefinition(db, row.definition);
      const pending = yield* db
        .select({
          start: pages.start,
          transactionId: pages.transactionId,
          recipients: pages.recipients,
        })
        .from(pages)
        .where(eq(pages.job, row.id))
        .orderBy(asc(pages.start));
      const remaining = row.total - row.applied;
      if (
        pending.reduce((total, p) => total + p.recipients.length, 0) !==
        remaining
      )
        throw new RequestError(
          "The frozen payout selection is incomplete.",
          409,
        );
      yield* requireReceiptCapacity(db, remaining);
      const { frozen, preview, plannedPoints } = yield* quotePages(
        db,
        ledger,
        row,
        pending,
      );
      yield* db.delete(pages).where(eq(pages.job, row.id));
      yield* db
        .insert(pages)
        .values(frozen.map((page) => ({ ...page, job: row.id })));
      const [next] = yield* db
        .update(jobs)
        .set({ preview, plannedPoints, status: "review", failure: null })
        .where(eq(jobs.id, row.id))
        .returning();
      return progress(next);
    }),
  );
}

// Membership, per-page approval tokens and IDs are frozen before dispatch. The
// payer holds the same transaction as each status update and receipt write.
export function payoutWorkflows(
  db: DatabaseConnection["Service"],
  readRun: (id: string) => Workflow<WorkOrigin | undefined>,
  wake: () => void,
  assertReady?: (ids: readonly string[]) => Workflow<void>,
  clock: () => number = Date.now,
) {
  const { approve, authorize } = managedAuthority(db, readRun, assertReady);
  const submit: PayoutSubmit = (op, automationId, parentId) =>
    workflow(
      db.transaction(() =>
        Effect.gen(function* () {
          const { jobId, platform, definition } = op;
          if (
            receiptId(jobId, "bulk") !== jobId ||
            jobId.length > 128 ||
            !definition.trim() ||
            definition.trim() !== definition
          )
            throw new RequestError(
              "Enter an exact points definition and payout ID.",
              422,
            );
          const existing = yield* db
            .select()
            .from(jobs)
            .where(
              and(
                eq(jobs.definition, definition),
                eq(jobs.platform, platform),
                eq(jobs.jobId, jobId),
              ),
            )
            .get();
          if (
            op.type === "payout-job" ||
            op.type === "cancel-payout" ||
            op.type === "review-remaining" ||
            op.type === "commit-payout"
          ) {
            if (!existing)
              throw new RequestError(
                "No payout with this definition, platform and ID.",
                404,
              );
            if (op.type === "payout-job") return progress(existing);
            if (existing.preview !== op.preview)
              throw new RequestError(
                "Use the preview token for this payout.",
                409,
              );
            if (op.type === "review-remaining") {
              yield* approve(automationId, parentId);
              return yield* reviewRemaining(db, existing);
            }
            if (op.type === "cancel-payout") {
              if (
                existing.status === "completed" ||
                existing.status === "cancelled"
              )
                return progress(existing);
              yield* approve(automationId, parentId);
              yield* db.delete(pages).where(eq(pages.job, existing.id));
              const [cancelled] = yield* db
                .update(jobs)
                .set({ status: "cancelled", approval: null })
                .where(eq(jobs.id, existing.id))
                .returning();
              return progress(cancelled);
            }
            if (
              existing.status === "cancelled" ||
              existing.status === "conflict"
            )
              throw new RequestError(
                "Payout stopped. Review unpaid viewers after a conflict.",
                409,
              );
            if (existing.status !== "review") return progress(existing);
            const approval = yield* approve(automationId, parentId);
            yield* requireReceiptCapacity(
              db,
              existing.total - existing.applied,
            );
            const [started] = yield* db
              .update(jobs)
              .set({
                status: existing.total ? "running" : "completed",
                approval: existing.total ? approval : null,
                turn: nextTurn,
              })
              .where(eq(jobs.id, existing.id))
              .returning();
            return progress(started);
          }
          const { mode, useMultipliers } = op;
          const amount = integer(op.amount);
          if (!amount)
            throw new RequestError("Award a positive integer amount.", 422);
          const request = fingerprint([
            definition,
            platform,
            jobId,
            amount,
            useMultipliers,
            mode,
            op.type,
            ...(op.type === "award-audience"
              ? [op.accountId, op.snapshot]
              : [op.comparison, integer(op.cutoff)]),
          ]);
          if (existing) {
            if (existing.request !== request)
              throw new RequestError(
                "This payout ID is already assigned to a different selection or rule.",
                409,
              );
            return progress(existing);
          }
          const approval = yield* approve(automationId, parentId);
          const ledger = yield* findDefinition(db, definition);
          const { users, asOf } = yield* selection(db, op, clock());
          const total = users.length;
          if (total > 10000)
            throw new RequestError(
              "Select at most 10,000 recipients for one payout.",
              409,
            );
          const usage = yield* db.get<{
            jobs: number;
            open: number;
            pending: number;
          }>(sql`select count(*) jobs,
      count(*) filter(where status in ('running','review','conflict')) as open,
      coalesce(sum(total-applied) filter(where status in ('running','review','conflict')),0) pending from points_payout_jobs`);
          if (
            usage &&
            (usage.jobs >= 10000 ||
              usage.open >= 128 ||
              usage.pending + total > 100000)
          )
            throw new RequestError(
              "Managed payout capacity reached. Review open and retained jobs.",
              409,
            );
          yield* requireReceiptCapacity(db, total);
          const membership: FrozenPage[] = [];
          for (let start = 0; start < total; start += pageSize) {
            membership.push({
              start,
              transactionId: payoutPrefix + request + "/" + start,
              recipients: users
                .slice(start, start + pageSize)
                .map((r) => r.userId),
            });
          }
          const { frozen, plannedPoints, preview } = yield* quotePages(
            db,
            ledger,
            {
              definition,
              platform,
              amount,
              useMultipliers,
              request,
              asOf,
              conflicts: 0,
              appliedPoints: "0",
            },
            membership,
          );
          const [job] = yield* db
            .insert(jobs)
            .values({
              definition,
              platform,
              jobId,
              request,
              amount,
              useMultipliers,
              preview,
              total,
              asOf,
              applied: 0,
              plannedPoints,
              conflicts: 0,
              appliedPoints: "0",
              status:
                mode === "review" ? "review" : total ? "running" : "completed",
              turn: nextTurn,
              approval: mode === "run" && total ? approval : null,
            })
            .returning();
          if (frozen.length)
            yield* db
              .insert(pages)
              .values(frozen.map((page) => ({ ...page, job: job.id })));
          return progress(job);
        }).pipe(
          Effect.tap((result) =>
            result.status === "running" && op.type !== "payout-job"
              ? db.$client.afterCommit(Effect.sync(wake))
              : Effect.void,
          ),
        ),
      ),
    );
  const process = workflow(
    Effect.gen(function* () {
      const candidate = yield* db
        .select({ id: jobs.id, applied: jobs.applied, preview: jobs.preview })
        .from(jobs)
        .where(eq(jobs.status, "running"))
        .orderBy(asc(jobs.turn), asc(jobs.id))
        .limit(1)
        .get();
      if (!candidate) return false;
      const current = and(
        eq(jobs.id, candidate.id),
        eq(jobs.applied, candidate.applied),
        eq(jobs.preview, candidate.preview),
        eq(jobs.status, "running"),
      );
      const pending = and(
        eq(pages.job, candidate.id),
        eq(pages.start, candidate.applied),
      );
      const page = workflow(
        db.transaction(() =>
          Effect.gen(function* () {
            const row = yield* db.select().from(jobs).where(current).get();
            if (!row) return;
            const target = yield* db.select().from(pages).where(pending).get();
            if (!row.approval || !target)
              throw new RequestError(
                "This payout has no reviewed page or approval.",
                409,
              );
            yield* authorize(row.approval);
            const ledger = yield* findDefinition(db, row.definition);
            const receipt = yield* pointsPage(
              db,
              ledger,
              {
                type: "update-bulk",
                definition: row.definition,
                platform: row.platform,
                amount: String(row.amount),
                useMultipliers: row.useMultipliers,
                transactionId: target.transactionId,
                userIds: target.recipients,
                preview: target.preview,
              },
              "managed",
            );
            const applied = row.applied + receipt.affected;
            const complete = applied === row.total;
            yield* db.delete(pages).where(pending);
            yield* db
              .update(jobs)
              .set({
                applied,
                appliedPoints: String(
                  receipt.changes.reduce(
                    (sum, change) => sum + BigInt(change.amount),
                    BigInt(row.appliedPoints),
                  ),
                ),
                transactionId: target.transactionId,
                turn: nextTurn,
                ...(complete
                  ? { status: "completed" as const, approval: null }
                  : {}),
              })
              .where(current);
          }),
        ),
      );
      yield* page.pipe(
        Effect.catch((error) =>
          workflow(
            db.transaction(() =>
              Effect.gen(function* () {
                // Cancellation and concurrent workers win over a stale failure.
                yield* db
                  .update(jobs)
                  .set({
                    status: "conflict",
                    conflicts: sql`conflicts+1`,
                    approval: null,
                    failure:
                      error._tag === "RequestError"
                        ? error.message.slice(0, 256)
                        : "Page failed to commit. Inspect the payout before retrying.",
                  })
                  .where(current);
              }),
            ),
          ),
        ),
      );
      return true;
    }),
  );
  return { submit, process };
}

export const makePayoutWorker = Effect.fn(function* (
  db: DatabaseConnection["Service"],
  readRun: (id: string) => Workflow<WorkOrigin | undefined>,
  failure: (message: string) => void,
  assertReady?: (ids: readonly string[]) => Workflow<void>,
) {
  const owner = yield* makeManagedWorker(
    (wake) => payoutWorkflows(db, readRun, wake, assertReady),
    failure,
  );
  return owner.submit;
});
