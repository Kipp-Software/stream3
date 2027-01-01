import { createHash } from "node:crypto";
import { viewerScope, viewerTargets } from "./viewer-targets.ts";
import { nextAutomationValue } from "./value-model.ts";
import * as Effect from "effect/Effect";
import { and, count, eq, inArray, sql } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase as Db } from "drizzle-orm/effect-sqlite-node";
import {
  isAutomationValue,
  viewerPopulation,
  equalAutomationValues,
  type AutomationValue,
  type AutomationInput,
  type DataCommand,
  type StorageOperation,
} from "@stream3/contracts";
import {
  workflow,
  type ProjectionDraft,
  type Workflow,
} from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import { assertWritable, mutateCollection } from "./collection-index.ts";
import { dataJobs as jobs, viewerWork } from "./plugin-data-schema.ts";
import { collectionEntries as entries } from "./storage-schema.ts";
import {
  observedKnownUsers as users,
  observedUserAccounts as accounts,
} from "../observed-users-schema.ts";
import type { AutomationValues } from "./values.ts";

type Op = DataCommand<"collection-batch" | "viewer-batch">;
type Job = typeof jobs.$inferSelect;
type Row = { key: string; revision: string; value: string | null };
type Entry = { key: string; revision: number; value: AutomationValue };
type Change = Extract<
  StorageOperation,
  { type: "collection-mutate" }
>["changes"][number];
const mismatch = () =>
  new RequestError(
    "Batch changed or selection mismatch. Inspect its current progress.",
    409,
  );
const bump = (job: Job) => ({
  revision: job.revision,
  status: job.status,
  processed: job.processed,
  total: job.total,
  changed: job.changed,
  conflictCount: job.conflicts,
  conflicts: [] as string[],
});
const identify = Effect.fn(function* (db: Db, op: Op) {
  if (op.type === "collection-batch") return { mode: op.mode, scope: "" };
  const epoch = viewerPopulation(op.population).roster
    ? (yield* db
        .select()
        .from(accounts)
        .where(
          and(
            eq(accounts.platform, op.platform),
            eq(accounts.accountId, op.accountId),
          ),
        )
        .get())?.epoch
    : op.population;
  if (!epoch && (op.command === "start" || op.command === "run"))
    throw new RequestError("Select an observed account first", 409);
  // Bind a job to the exact reviewed selection and mutation without persisting
  // a second copy of the value. Status and resume must match this identity too.
  const mutation =
    op.mode === "set"
      ? op.value
      : op.mode === "increment"
        ? [op.amount, op.createMissing]
        : null;
  return {
    mode: "viewer-" + op.mode,
    scope:
      createHash("sha256")
        .update(
          JSON.stringify([
            op.platform,
            op.accountId,
            op.population,
            op.key,
            op.userIds,
            mutation,
          ]),
        )
        .digest("hex") +
      "." +
      (epoch ?? ""),
  };
});
const stageViewers = Effect.fn(function* (
  db: Db,
  owner: AutomationValues,
  op: DataCommand<"viewer-batch">,
) {
  if (op.mode === "erase-viewer") {
    const scope = viewerScope(op) + op.userIds[0];
    const keys = Object.keys((yield* owner.list(scope)).values);
    const rows: { key: string; revision: string }[] = [];
    for (const key of keys) {
      const current = yield* owner.versioned(scope, key);
      if (current) rows.push({ key, revision: current.mutationId });
    }
    return rows;
  }
  const targets = yield* viewerTargets(db, owner, op);
  const absent = viewerPopulation(op.population).temporary
    ? owner.temporaryEpoch
    : "";
  return targets
    .filter((row) => row.revision || op.mode !== "clear")
    .map((row) => ({ key: row.userId, revision: row.revision || absent }));
});
const members = (op: DataCommand<"viewer-batch">) =>
  sql`platform=${op.platform} and account_id=${op.accountId}`;
const stage = Effect.fn(function* (db: Db, op: Op, owner?: AutomationValues) {
  const { collection, jobId } = op;
  if (op.type === "collection-batch") {
    if (op.mode === "import") return 0;
    yield* db.run(sql`insert into automation_collection_targets(collection,job_id,key,revision,value)
   select ${collection},${jobId},key,revision,${op.mode === "export" ? sql`value` : sql`null`}
   from automation_collection_entries where collection=${collection}`);
  } else {
    if (!owner) throw mismatch();
    const targets = yield* stageViewers(db, owner, op);
    yield* db.run(sql`insert into automation_collection_targets(collection,job_id,key,revision,value)
      select ${collection},${jobId},json_extract(value,'$.key'),json_extract(value,'$.revision'),null from json_each(${JSON.stringify(targets)})`);
  }
  const total =
    (yield* db.get<{ n: number }>(
      sql`select count(*) n from automation_collection_targets where collection=${collection} and job_id=${jobId}`,
    ))?.n ?? 0;
  const quota = yield* db.get<{ n: number; bytes: number }>(
    sql`select count(*) n,coalesce(sum(length(cast(value as blob))),0) bytes from automation_collection_targets`,
  );
  if ((quota?.n ?? 0) > 300000 || (quota?.bytes ?? 0) > 256 * 1024 * 1024)
    throw new RequestError(
      "Discard a finished snapshot to free batch space (300000 targets or 256 MiB)",
      409,
    );
  return total;
});
const begin = Effect.fn(function* (db: Db, op: Op, owner?: AutomationValues) {
  const { collection, jobId, command, expectedRevision } = op;
  yield* assertWritable(db, collection);
  const where = and(eq(jobs.collection, collection), eq(jobs.jobId, jobId));
  const prior = yield* db.select().from(jobs).where(where).get();
  const { scope, mode } = yield* identify(db, op);
  if (command === "start" || command === "run") {
    if (prior || expectedRevision !== 0) throw mismatch();
    if (((yield* db.select({ n: count() }).from(jobs).get())?.n ?? 0) >= 1024)
      throw new RequestError(
        "Batch limit reached (1024). Discard completed jobs.",
        409,
      );
    const migration =
      op.type === "collection-batch" ? (op.migration ?? null) : null;
    if (!!migration !== (mode === "migrate"))
      throw new RequestError(
        "Choose exactly one migration for a migration batch",
        422,
      );
    const job: Job = {
      collection,
      jobId,
      status: "running",
      mode,
      scope,
      cursor: "",
      changed: 0,
      total: 0,
      processed: 0,
      revision: 1,
      conflicts: 0,
      migration,
    };
    yield* db.insert(jobs).values(job);
    job.total = yield* stage(db, op, owner);
    if (!job.total && mode !== "import") job.status = "completed";
    yield* db
      .update(jobs)
      .set({ total: job.total, status: job.status })
      .where(where);
    return { job, advance: false };
  }
  if (!prior || prior.mode !== mode) throw mismatch();
  const expired = prior.scope !== scope;
  if (
    expired &&
    (op.type !== "viewer-batch" ||
      prior.scope.split(".")[0] !== scope.split(".")[0])
  )
    throw mismatch();
  // Observation history can be removed while a checkpoint is paused.
  // Permit recovery of revision and counts for cancellation and disposal,
  // without returning old IDs or touching a replacement account.
  if (
    expired &&
    (command === "advance" || command === "resume" || command === "commit")
  )
    throw new RequestError(
      "Viewer account changed. Cancel and discard this snapshot.",
      409,
    );
  if (command === "status") return { job: prior, advance: false, expired };
  if (prior.revision !== expectedRevision) throw mismatch();
  if (command === "discard") {
    if (prior.status === "running")
      throw new RequestError("Cancel the active job before discarding it", 409);
    yield* db.delete(jobs).where(where);
    return { job: prior, advance: false };
  }
  if (command === "commit") {
    if (prior.status !== "running") throw mismatch();
    prior.revision++;
    yield* db.update(jobs).set({ revision: prior.revision }).where(where);
    return { job: prior, advance: false };
  }
  if (command === "advance") {
    if (prior.status !== "running") throw mismatch();
    return { job: prior, advance: true };
  }
  if (
    command === "cancel"
      ? prior.status !== "running"
      : prior.status !== "cancelled"
  )
    throw mismatch();
  prior.status = command === "cancel" ? "cancelled" : "running";
  prior.revision++;
  yield* db
    .update(jobs)
    .set({ status: prior.status, revision: prior.revision })
    .where(where);
  return { job: prior, advance: false, expired };
});
const nextRows = (db: Db, job: Job, limit: number) =>
  db.all<Row>(
    sql`select key,revision,value from automation_collection_targets where collection=${job.collection} and job_id=${job.jobId} and key>${job.cursor} order by key limit ${limit}`,
  );
const lastPage = Effect.fn(function* (db: Db, job: Job) {
  const page = yield* db.get<{ conflicts: string; entries: string }>(
    sql`select conflicts,entries from automation_collection_last_pages where collection=${job.collection} and job_id=${job.jobId}`,
  );
  return {
    conflicts: page ? (JSON.parse(page.conflicts) as string[]) : [],
    entries: page ? (JSON.parse(page.entries) as Entry[]) : [],
  };
});
const finish = Effect.fn(function* (
  db: Db,
  job: Job,
  changed: number,
  processed: number,
  conflicts: string[],
  last: string,
  complete: boolean,
  exported: Entry[] = [],
  managed = false,
) {
  yield* db.run(
    sql`insert or replace into automation_collection_last_pages values(${job.collection},${job.jobId},${JSON.stringify(conflicts)},${JSON.stringify(exported)})`,
  );
  // A cancel token remains useful across competing page writes. Only control
  // transitions change the revision while Live owns the cursor.
  if (!managed || complete) job.revision++;
  job.changed += changed;
  job.processed += processed;
  job.conflicts += conflicts.length;
  job.cursor = last;
  if (complete) job.status = "completed";
  yield* db
    .update(jobs)
    .set(job)
    .where(and(eq(jobs.collection, job.collection), eq(jobs.jobId, job.jobId)));
  return { ...bump(job), conflicts };
});
function migrate(value: AutomationValue, job: Job): AutomationValue {
  const step = job.migration;
  if (!step) return value;
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new RequestError("Migration requires objects.", 409);
  const next = { ...value };
  if (step.type === "rename" && Object.hasOwn(next, step.from)) {
    if (Object.hasOwn(next, step.to))
      throw new RequestError("Migration would overwrite " + step.to, 409);
    next[step.to] = next[step.from]!;
    delete next[step.from];
  }
  if (step.type === "default" && !Object.hasOwn(next, step.field))
    next[step.field] = step.value;
  return next;
}
export const collectionBatch = Effect.fn(function* (
  db: Db,
  op: DataCommand<"collection-batch">,
) {
  const { job, advance } = yield* begin(db, op);
  const exported: Entry[] = [];
  if (!advance)
    return {
      ...bump(job),
      ...(op.command === "discard" ? { status: "discarded" } : {}),
      ...(yield* lastPage(db, job)),
    };
  if (op.mode === "export") {
    const rows = yield* nextRows(db, job, 10);
    for (const row of rows) {
      const item = {
        key: row.key,
        revision: Number(row.revision),
        value: JSON.parse(row.value!) as AutomationValue,
      };
      if (!isAutomationValue([...exported, item])) break;
      exported.push(item);
    }
    const n = exported.length;
    return {
      ...(yield* finish(
        db,
        job,
        n,
        n,
        [],
        exported.at(-1)?.key ?? job.cursor,
        job.processed + n >= job.total,
        exported,
      )),
      entries: exported,
    };
  }
  const importing = op.mode === "import";
  if (importing && !op.rows?.length)
    throw new RequestError("Supply a bounded import page", 422);
  const targets = importing
    ? op.rows!.map((r) => ({
        key: r.key,
        revision: String(r.expectedRevision),
        value: r.value,
      }))
    : yield* nextRows(db, job, 64);
  if (
    !targets.length ||
    new Set(targets.map((t) => t.key)).size !== targets.length
  )
    throw new RequestError("Use distinct keys in each page", 422);
  const before = yield* db
    .select()
    .from(entries)
    .where(
      and(
        eq(entries.collection, op.collection),
        inArray(
          entries.key,
          targets.map((r) => r.key),
        ),
      ),
    );
  const current = new Map(before.map((r) => [r.key, r]));
  const conflicts: string[] = [];
  const changes: Change[] = [];
  for (const target of targets) {
    const key = target.key,
      expectedRevision = Number(target.revision),
      row = current.get(key);
    if ((row?.revision ?? 0) !== expectedRevision) {
      conflicts.push(key);
      continue;
    }
    if (op.mode === "delete")
      changes.push({ type: "delete", key, expectedRevision });
    else
      changes.push({
        type: "set",
        key,
        expectedRevision,
        value: importing ? target.value : migrate(row!.value, job),
      });
  }
  if (changes.length)
    yield* mutateCollection(db, job.collection, changes, importing);
  const n = targets.length;
  if (importing) job.total += n;
  return {
    ...(yield* finish(
      db,
      job,
      changes.length,
      n,
      conflicts,
      targets.at(-1)!.key,
      importing ? op.final === true : job.processed + n >= job.total,
    )),
    entries: exported,
  };
});
// Page writes, conflict IDs and the checkpoint share the value owner's
// transaction. A lost response can only be reconciled by reading status.
export function viewerBatch(
  db: Db,
  owner: AutomationValues,
  op: DataCommand<"viewer-batch">,
  input: Pick<AutomationInput, "valueTriggerChain">,
  automationId: string,
  host?: {
    retire: (
      ticket: number,
      project: ProjectionDraft["project"],
    ) => Workflow<void>;
  } & (
    | {
        type: "submit";
        enroll: (project: ProjectionDraft["project"]) => Workflow<void>;
      }
    | { type: "page"; ticket: number; authorize: () => Workflow<void> }
  ),
) {
  return owner.batch(
    (apply, inspect, project) =>
      workflow(
        Effect.gen(function* () {
          if (op.afterConflict !== undefined && op.command !== "status")
            throw new RequestError("Use status to page through conflicts", 422);
          const where = and(
            eq(viewerWork.collection, op.collection),
            eq(viewerWork.jobId, op.jobId),
          );
          const record = yield* db
            .select({ ticket: viewerWork.ticket, failure: viewerWork.failure })
            .from(viewerWork)
            .where(where)
            .get();
          const managed = record?.failure === null;
          if (host?.type === "page") {
            if (
              !managed ||
              record.ticket !== host.ticket ||
              op.command !== "advance"
            )
              throw mismatch();
            yield* host.authorize();
          } else if (
            managed &&
            op.command !== "status" &&
            (op.command !== "cancel" || host?.type !== "submit")
          ) {
            throw new RequestError(
              "Live owns this job. Inspect its status or cancel first.",
              409,
            );
          }
          const { job, advance, expired } = yield* begin(db, op, owner);
          const temporary = viewerPopulation(op.population).temporary;
          const capacity = yield* inspect(temporary);
          const needsNew =
            op.mode === "set" || (op.mode === "increment" && op.createMissing);
          const remaining = () =>
            Effect.gen(function* () {
              if (
                !needsNew ||
                expired ||
                job.status !== "running" ||
                host?.type === "page"
              )
                return 0;
              const count = yield* db.get<{ n: number }>(
                sql`select count(*) n from automation_collection_targets where collection=${op.collection} and job_id=${op.jobId} and key>${job.cursor} and revision=${temporary ? owner.temporaryEpoch : ""}`,
              );
              return count?.n ?? 0;
            });
          const newValues = advance ? 0 : yield* remaining();
          const summary = {
            jobId: job.jobId,
            managed,
            failure: record?.failure ?? null,
            capacity: { ...capacity, newValues },
          };
          if (op.command === "run" || op.command === "commit") {
            if (host?.type !== "submit")
              throw new RequestError(
                "Managed viewer jobs require a Live host",
                409,
              );
            if (capacity.usedValues + newValues > capacity.valueLimit)
              throw new RequestError(
                "Insufficient viewer capacity for this selection",
                409,
              );
            if (job.status === "running") {
              yield* host.enroll(project);
              summary.managed = true;
            }
          }
          if (
            op.command === "cancel" ||
            op.command === "resume" ||
            op.command === "discard"
          ) {
            if (record) {
              yield* db.delete(viewerWork).where(where);
              if (host) yield* host.retire(record.ticket, project);
            }
            summary.managed = false;
            summary.failure = null;
          }
          if (!advance) {
            const progress = {
              ...bump(job),
              ...summary,
              ...(op.command === "discard"
                ? { status: "discarded" as const }
                : {}),
            };
            if (expired) return { ...progress, nextConflict: null };
            if (op.afterConflict !== undefined) {
              const rows = yield* db.all<{ key: string }>(
                sql`select key from automation_collection_targets where collection=${job.collection} and job_id=${job.jobId} and key>${op.afterConflict} and value='conflict' order by key limit 33`,
              );
              return {
                ...progress,
                conflicts: rows.slice(0, 32).map((row) => row.key),
                nextConflict: rows.length > 32 ? rows[31].key : null,
              };
            }
            return {
              ...progress,
              conflicts: (yield* lastPage(db, job)).conflicts,
              nextConflict: null,
            };
          }
          const rows = yield* nextRows(db, job, 32);
          const conflicts: string[] = [];
          const { roster } = viewerPopulation(op.population);
          const absent = temporary ? owner.temporaryEpoch : "";
          let changed = 0;
          for (const row of rows) {
            const userId = op.mode === "erase-viewer" ? op.userIds[0] : row.key;
            const key = op.mode === "erase-viewer" ? row.key : op.key;
            const scope = viewerScope(op) + userId;
            const observed =
              !roster ||
              !!(yield* db
                .select({ id: users.userId })
                .from(users)
                .where(and(members(op), eq(users.userId, userId)))
                .get());
            const current = yield* owner.versioned(scope, key);
            if (
              !observed ||
              (current?.mutationId ?? absent) !== row.revision ||
              (op.mode === "increment" &&
                (current
                  ? typeof current.value !== "number" ||
                    !Number.isFinite(current.value + op.amount)
                  : !op.createMissing))
            ) {
              conflicts.push(row.key);
              continue;
            }
            const next =
              op.mode === "increment"
                ? nextAutomationValue("increment", op.amount, current?.value)
                : op.mode === "set"
                  ? nextAutomationValue("set", op.value, current?.value)
                  : undefined;
            if (!equalAutomationValues(current?.value, next)) {
              yield* apply(scope, key, () => next);
              changed++;
            }
          }
          if (conflicts.length)
            yield* db.run(
              sql`update automation_collection_targets set value='conflict' where collection=${job.collection} and job_id=${job.jobId} and key in (select value from json_each(${JSON.stringify(conflicts)}))`,
            );
          const page = yield* finish(
            db,
            job,
            changed,
            rows.length,
            conflicts,
            rows.at(-1)?.key ?? job.cursor,
            job.processed + rows.length >= job.total,
            [],
            managed,
          );
          if (managed) {
            if (page.status === "completed") {
              yield* db.delete(viewerWork).where(where);
              if (host) yield* host.retire(record.ticket, project);
              summary.managed = false;
            } else
              yield* db
                .update(viewerWork)
                .set({
                  turn: sql`(select max(turn)+1 from automation_viewer_work)`,
                })
                .where(where);
          }
          return {
            ...page,
            ...summary,
            capacity: {
              ...(yield* inspect(temporary)),
              newValues: yield* remaining(),
            },
            nextConflict: null,
          };
        }),
      ),
    { input, automationId },
  );
}
