import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  ne,
  notInArray,
} from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import {
  TwitchModeratorRestorationJobSchema,
  TwitchModeratorRestorationHistorySchema,
  twitchModeratorRestorationTerminalPhases,
  type TwitchModeratorRestorationJob as Job,
  type TwitchModeratorRestorationHistory,
} from "@stream3/contracts";
import { workflow, type Workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import { moderatorRestorations as rows } from "./moderator-restorations-schema.ts";

export type ModeratorRestorationReservation = Pick<
  Job,
  "id" | "accountId" | "targetId" | "targetLogin" | "duration"
>;
export type ModeratorRestorationChange =
  | { type: "start-demotion" | "start-timeout"; attemptId: string }
  | { type: "demoted" | "restored"; attemptId: string }
  | { type: "waiting"; attemptId: string; createdAt: number; endsAt: number }
  | { type: "start-restore"; attemptId: string; manual?: boolean }
  | { type: "retry-read"; nextCheckAt: number; reason: "account-unavailable" }
  | {
      type: "hold";
      reason: NonNullable<Job["reasonCode"]>;
      stage: Job["uncertainStage"];
      attemptId?: string;
    }
  | { type: "failed"; attemptId?: string }
  | { type: "reconciled" | "abandon" };
export type ModeratorRestorationTransition = {
  id: string;
  revision: number;
  change: ModeratorRestorationChange;
};
export type ModeratorRestorationDue = {
  job: Job | null;
  nextDue: number | null;
};
export interface ModeratorRestorationHooks {
  reserve(
    plan: ModeratorRestorationReservation,
    isCurrent: () => boolean,
  ): Promise<Job>;
  transition(
    input: ModeratorRestorationTransition,
    isCurrent?: () => boolean,
  ): Promise<Job>;
  supersede(
    accountId: string,
    targetId: string,
    intentId: string,
    isCurrent: () => boolean,
  ): Promise<void>;
  snapshotDue(accountId: string, now: number): Promise<ModeratorRestorationDue>;
  get(id: string): Promise<Job>;
  history(
    accountId?: string | null,
    authorized?: boolean,
  ): Promise<TwitchModeratorRestorationHistory>;
  recoverInterrupted(): Promise<void>;
}

const terminal = twitchModeratorRestorationTerminalPhases;
const active = () => notInArray(rows.phase, [...terminal]);
const uuid = Schema.is(TwitchModeratorRestorationJobSchema.fields.id);
const time = (value: number) => Number.isSafeInteger(value) && value >= 0;
function fence(current: (() => boolean) | undefined) {
  if (!current?.())
    throw new RequestError(
      "The Twitch account changed. Refresh before continuing restoration.",
      409,
    );
}
function validate(value: Job): Job {
  if (!Schema.is(TwitchModeratorRestorationJobSchema)(value))
    throw new RequestError("Invalid moderator restoration state", 422);
  return value;
}
const stage = (phase: Job["phase"]): Job["uncertainStage"] => {
  switch (phase) {
    case "demoting":
      return "demotion";
    case "timing-out":
      return "timeout";
    case "restoring":
      return "restoration";
    default:
      return null;
  }
};
/** Live SQL domain only. Accounts owns provider I/O, its lease and the scoped due worker. */
export function makeModeratorRestorations(
  orm: EffectSQLiteNodeDatabase,
  now: () => number = Date.now,
) {
  const transaction = <A, E>(
    body: (db: EffectSQLiteNodeDatabase) => Effect.Effect<A, E>,
  ): Workflow<A> =>
    workflow(orm.transaction((db) => body(db)).pipe(Effect.uninterruptible));
  const clock = () => {
    const value = now();
    if (!time(value)) throw new RequestError("System clock is invalid", 409);
    return value;
  };
  const read = (db: EffectSQLiteNodeDatabase, id: string) =>
    Effect.gen(function* () {
      const row = yield* db.select().from(rows).where(eq(rows.id, id)).get();
      if (!row)
        throw new RequestError(
          "Moderator restoration no longer exists. Refresh history.",
          404,
        );
      return validate(row);
    });
  const prune = (db: EffectSQLiteNodeDatabase, preserveId?: string) =>
    Effect.gen(function* () {
      const old = yield* db
        .select({ id: rows.id })
        .from(rows)
        .where(
          and(
            inArray(rows.phase, terminal),
            preserveId ? ne(rows.id, preserveId) : undefined,
          ),
        )
        .orderBy(desc(rows.updatedAt), desc(rows.id))
        .limit(preserveId ? 199 : 200);
      const retained = preserveId
        ? [
            preserveId,
            ...old.map((row) => row.id).filter((id) => id !== preserveId),
          ]
        : old.map((row) => row.id);
      if (retained.length)
        yield* db
          .delete(rows)
          .where(
            and(inArray(rows.phase, terminal), notInArray(rows.id, retained)),
          );
    });
  const update = (
    db: EffectSQLiteNodeDatabase,
    prior: Job,
    patch: Partial<Job>,
  ) =>
    Effect.gen(function* () {
      const next = validate({
        ...prior,
        ...patch,
        id: prior.id,
        revision: prior.revision + 1,
        updatedAt: Math.max(prior.updatedAt, clock()),
      });
      const changed = yield* db
        .update(rows)
        .set(next)
        .where(and(eq(rows.id, prior.id), eq(rows.revision, prior.revision)))
        .returning({ id: rows.id });
      if (changed.length !== 1)
        throw new RequestError(
          "Moderator restoration changed. Refresh history.",
          409,
        );
      return next;
    });
  return {
    reserve: (
      plan: ModeratorRestorationReservation,
      isCurrent: () => boolean,
    ) =>
      transaction((db) =>
        Effect.gen(function* () {
          fence(isCurrent);
          const at = clock();
          const value = validate({
            ...plan,
            revision: 1,
            createdAt: at,
            updatedAt: at,
            timeoutCreatedAt: null,
            endsAt: null,
            nextCheckAt: null,
            phase: "prepared",
            reasonCode: null,
            uncertainStage: null,
            lastAttemptId: null,
            supersededBy: null,
          });
          if (value.accountId === value.targetId)
            throw new RequestError(
              "Cannot restore your own moderator role",
              422,
            );
          if (
            yield* db
              .select({ id: rows.id })
              .from(rows)
              .where(eq(rows.id, value.id))
              .get()
          )
            throw new RequestError(
              "This restoration attempt already exists. Reconcile its history.",
              409,
            );
          const prior = yield* db
            .select()
            .from(rows)
            .where(
              and(
                active(),
                eq(rows.accountId, value.accountId),
                eq(rows.targetId, value.targetId),
              ),
            )
            .get();
          if (prior && stage(prior.phase))
            throw new RequestError(
              "A restoration mutation is still pending. Wait for its outcome before replacing it.",
              409,
            );
          const total =
            (yield* db.select({ n: count() }).from(rows).where(active()).get())
              ?.n ?? 0;
          if (total - (prior ? 1 : 0) >= 256)
            throw new RequestError(
              "Moderator restoration has 256 active jobs. Resolve pending history before trying again.",
              503,
            );
          if (prior)
            yield* update(db, validate(prior), {
              phase: "superseded",
              supersededBy: value.id,
              reasonCode: "superseded",
              nextCheckAt: null,
            });
          yield* db.insert(rows).values(value);
          yield* prune(db);
          fence(isCurrent);
          return value;
        }),
      ),
    transition: (
      input: ModeratorRestorationTransition,
      isCurrent?: () => boolean,
    ) =>
      transaction((db) =>
        Effect.gen(function* () {
          const prior = yield* read(db, input.id);
          if (
            prior.revision !== input.revision ||
            terminal.some((value) => value === prior.phase)
          )
            throw new RequestError(
              "Moderator restoration changed. Refresh history.",
              409,
            );
          const change = input.change;
          const requirePhase = (...phases: Job["phase"][]) => {
            if (!phases.includes(prior.phase))
              throw new RequestError(
                "This restoration transition is no longer valid",
                409,
              );
          };
          const attempt = (id: string) => {
            if (!uuid(id) || prior.lastAttemptId !== id)
              throw new RequestError(
                "Restoration acknowledgement does not match its attempt",
                409,
              );
          };
          const dispatch = (id: string) => {
            fence(isCurrent);
            if (!uuid(id) || id === prior.lastAttemptId)
              throw new RequestError("Invalid new restoration attempt", 422);
          };
          let guarded = false;
          let patch: Partial<Job>;
          switch (change.type) {
            case "start-demotion":
              requirePhase("prepared");
              dispatch(change.attemptId);
              guarded = true;
              patch = { phase: "demoting", lastAttemptId: change.attemptId };
              break;
            case "demoted":
              requirePhase("demoting");
              attempt(change.attemptId);
              patch = {
                phase: "demoted",
                reasonCode: null,
                uncertainStage: null,
              };
              break;
            case "start-timeout":
              requirePhase("demoted");
              dispatch(change.attemptId);
              guarded = true;
              patch = { phase: "timing-out", lastAttemptId: change.attemptId };
              break;
            case "waiting":
              requirePhase("timing-out");
              attempt(change.attemptId);
              if (
                !time(change.createdAt) ||
                !time(change.endsAt) ||
                change.endsAt <= change.createdAt ||
                change.endsAt - change.createdAt !== prior.duration * 1000
              )
                throw new RequestError(
                  "Timeout confirmation does not match the requested duration",
                  422,
                );
              patch = {
                phase: "waiting",
                timeoutCreatedAt: change.createdAt,
                endsAt: change.endsAt,
                nextCheckAt: change.endsAt,
                reasonCode: null,
                uncertainStage: null,
              };
              break;
            case "start-restore":
              requirePhase(
                ...(change.manual
                  ? (["waiting", "needs-attention"] as const)
                  : (["waiting"] as const)),
              );
              dispatch(change.attemptId);
              guarded = true;
              if (
                !change.manual &&
                (prior.endsAt === null ||
                  clock() < prior.endsAt ||
                  (prior.nextCheckAt !== null && clock() < prior.nextCheckAt))
              )
                throw new RequestError("Restoration is not due yet", 409);
              patch = {
                phase: "restoring",
                lastAttemptId: change.attemptId,
                nextCheckAt: null,
                reasonCode: null,
                uncertainStage: null,
              };
              break;
            case "restored":
              requirePhase("restoring");
              attempt(change.attemptId);
              patch = {
                phase: "restored",
                reasonCode: null,
                uncertainStage: null,
                nextCheckAt: null,
              };
              break;
            case "retry-read":
              requirePhase("waiting");
              fence(isCurrent);
              guarded = true;
              if (
                !time(change.nextCheckAt) ||
                change.nextCheckAt <= clock() ||
                prior.endsAt === null ||
                change.nextCheckAt < prior.endsAt
              )
                throw new RequestError("Invalid restoration retry time", 422);
              patch = {
                nextCheckAt: change.nextCheckAt,
                reasonCode: change.reason,
              };
              break;
            case "hold":
              if (stage(prior.phase)) attempt(change.attemptId ?? "");
              patch = {
                phase: "needs-attention",
                reasonCode: change.reason,
                uncertainStage: stage(prior.phase) ?? change.stage,
                nextCheckAt: null,
              };
              break;
            case "failed":
              requirePhase("prepared", "demoting");
              if (prior.phase === "demoting") attempt(change.attemptId ?? "");
              patch = {
                phase: "failed",
                reasonCode: "provider-rejected",
                nextCheckAt: null,
              };
              break;
            case "reconciled":
              requirePhase("waiting", "needs-attention");
              fence(isCurrent);
              guarded = true;
              patch = {
                phase: "restored",
                reasonCode: null,
                uncertainStage: null,
                nextCheckAt: null,
              };
              break;
            case "abandon":
              requirePhase("waiting", "needs-attention", "prepared", "demoted");
              fence(isCurrent);
              guarded = true;
              patch = {
                phase: "abandoned",
                reasonCode: "user-abandoned",
                nextCheckAt: null,
              };
              break;
          }
          const next = yield* update(db, prior, patch);
          yield* prune(
            db,
            terminal.some((value) => value === next.phase)
              ? next.id
              : undefined,
          );
          if (guarded) fence(isCurrent);
          return next;
        }),
      ),
    supersede: (
      accountId: string,
      targetId: string,
      intentId: string,
      isCurrent: () => boolean,
    ) =>
      transaction((db) =>
        Effect.gen(function* () {
          fence(isCurrent);
          if (!uuid(intentId))
            throw new RequestError(
              "Invalid superseding moderation intent",
              422,
            );
          const prior = yield* db
            .select()
            .from(rows)
            .where(
              and(
                active(),
                eq(rows.accountId, accountId),
                eq(rows.targetId, targetId),
              ),
            )
            .get();
          if (prior) {
            if (stage(prior.phase))
              throw new RequestError(
                "A restoration mutation is still pending. Wait for its outcome before replacing it.",
                409,
              );
            yield* update(db, validate(prior), {
              phase: "superseded",
              reasonCode: "superseded",
              supersededBy: intentId,
              nextCheckAt: null,
            });
            yield* prune(db, prior.id);
          }
          fence(isCurrent);
        }),
      ),
    get: (id: string) => workflow(read(orm, id)),
    snapshotDue: (
      accountId: string,
      at: number,
    ): Workflow<ModeratorRestorationDue> =>
      workflow(
        Effect.gen(function* () {
          if (!time(at))
            throw new RequestError("Invalid restoration clock", 422);
          const next = yield* orm
            .select()
            .from(rows)
            .where(
              and(eq(rows.accountId, accountId), eq(rows.phase, "waiting")),
            )
            .orderBy(asc(rows.nextCheckAt), asc(rows.id))
            .limit(1)
            .get();
          if (!next) return { job: null, nextDue: null };
          const job = validate(next);
          if (job.nextCheckAt === null)
            throw new RequestError(
              "Restoration schedule is invalid. Reconcile history.",
              409,
            );
          return {
            job: job.nextCheckAt <= at ? job : null,
            nextDue: job.nextCheckAt,
          };
        }),
      ),
    history: (
      accountId: string | null = null,
      authorized = false,
    ): Workflow<TwitchModeratorRestorationHistory> =>
      workflow(
        Effect.gen(function* () {
          const saved = yield* orm
            .select()
            .from(rows)
            .orderBy(desc(rows.updatedAt), desc(rows.id))
            .limit(457);
          const result = {
            jobs: saved.map(validate),
            activeLimit: 256 as const,
            terminalLimit: 200 as const,
            accountId,
            authorized,
          };
          if (!Schema.is(TwitchModeratorRestorationHistorySchema)(result))
            throw new RequestError(
              "Restoration history exceeds its bounds or is invalid. Repair the stored history before continuing.",
              409,
            );
          return result;
        }),
      ),
    recoverInterrupted: (): Workflow<void> =>
      transaction((db) =>
        Effect.gen(function* () {
          const interrupted = yield* db
            .select()
            .from(rows)
            .where(
              inArray(rows.phase, [
                "prepared",
                "demoting",
                "demoted",
                "timing-out",
                "restoring",
              ]),
            )
            .limit(257);
          if (interrupted.length > 256)
            throw new RequestError(
              "Restoration history exceeds its active job limit",
              409,
            );
          for (const row of interrupted)
            yield* update(db, validate(row), {
              phase: "needs-attention",
              reasonCode: "interrupted",
              uncertainStage: stage(row.phase),
              nextCheckAt: null,
            });
        }),
      ),
    holdAfterRestore: (): Workflow<void> =>
      transaction((db) =>
        Effect.gen(function* () {
          const saved = yield* db
            .select()
            .from(rows)
            .where(active())
            .limit(257);
          if (saved.length > 256)
            throw new RequestError(
              "Restoration history exceeds its active job limit",
              409,
            );
          for (const row of saved)
            yield* update(db, validate(row), {
              phase: "needs-attention",
              reasonCode: "restored-backup",
              uncertainStage: stage(row.phase) ?? row.uncertainStage,
              nextCheckAt: null,
            });
        }),
      ),
  };
}
