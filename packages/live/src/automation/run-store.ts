import {
  observedStep,
  observedSteps,
  publishStep,
} from "../developer/step-events.ts";
import { settleAppCooldown } from "./app-cooldown.ts";
import { appendActionLifecycle } from "../developer/events.ts";
import { assertAutomationRuntimeText } from "@stream3/contracts";
import * as Effect from "effect/Effect";
import * as Schedule from "effect/Schedule";
import { and, or, desc, eq, inArray, notInArray, lt, sql } from "drizzle-orm";
import type { AutomationRun, AutomationRunSummary } from "@stream3/contracts";
import {
  automationRuns as runs,
  automationRunSteps as runSteps,
} from "./schema.ts";
import type { EventResources } from "../event-resources.ts";
import { PersistenceError, workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import { TerminalWriteError } from "./failure.ts";

export const activeRunStatuses = ["queued", "running", "waiting"] as const;
export const terminalRunStatuses = [
  "completed",
  "cancelled",
  "failed",
  "interrupted",
] as const;
const err = (message: string, status = 409) =>
  new RequestError(message, status);

export const queuedProductionRuns = (queue: string | undefined) =>
  and(
    eq(runs.status, "queued"),
    sql`json_extract(${runs.json}, '$.dryRun') = 0`,
    queue === undefined ? undefined : eq(runs.queue, queue),
  );

/** Owns persisted run projections, journal writes and terminal retention.
 * putRun composes inside the caller's transaction; logStep/finish own their transitions. */
export function automationRunStore(store: Pick<EventResources, "orm">) {
  // One SQL statement observes progress and journal at the same committed point,
  // including inspection and failure finalization outside a studio transaction.
  const getRun = (id: string) =>
    store.orm
      .select({
        json: runs.json,
        progress: runs.progress,
        status: runs.status,
        log: sql<string>`(
        SELECT json_group_array(json(entry)) FROM (
          SELECT ${runSteps.json} AS entry FROM ${runSteps}
          WHERE ${runSteps.runId} = ${runs.id} ORDER BY ${runSteps.index}
        )
      )`.mapWith(
          (value): AutomationRun["log"] =>
            JSON.parse(value) as AutomationRun["log"],
        ),
      })
      .from(runs)
      .where(eq(runs.id, id))
      .get()
      .pipe(
        Effect.map((row) =>
          row
            ? ({
                ...row.json,
                ...row.progress,
                status: row.status,
                log: row.log,
              } as AutomationRun)
            : undefined,
        ),
      );
  // Prune in the same transaction as every terminal transition. A periodic
  // delete quota cannot bound history when completion outpaces that quota.
  const pruneHistory = store.orm
    .delete(runs)
    .where(
      and(
        inArray(runs.status, terminalRunStatuses),
        sql`NOT EXISTS (SELECT 1 FROM community_extensions WHERE json_extract(json, '$.runId') = ${runs.id})`,
        sql`NOT EXISTS (SELECT 1 FROM automation_runs AS parent WHERE parent.status IN ('queued','running','waiting') AND (
          json_extract(parent.progress, '$.checkpoint.childRunId') = ${runs.id} OR
          EXISTS (SELECT 1 FROM json_each(parent.progress, '$.checkpoint.siblings') AS branch WHERE branch.value = ${runs.id})
        ))`,
        notInArray(
          runs.id,
          store.orm
            .select({ id: runs.id })
            .from(runs)
            .where(inArray(runs.status, terminalRunStatuses))
            .orderBy(desc(runs.created), desc(runs.id))
            .limit(1000),
        ),
      ),
    )
    .run();
  const persistRun = (run: AutomationRun) =>
    Effect.gen(function* () {
      const previous = yield* store.orm
        .select({ status: runs.status, observed: observedSteps() })
        .from(runs)
        .where(eq(runs.id, run.id))
        .get();
      yield* store.orm
        .update(runs)
        .set({
          status: run.status,
          progress: {
            updatedAt: run.updatedAt,
            startedAt: run.startedAt,
            finishedAt: run.finishedAt,
            cancelRequested: run.cancelRequested,
            completionReason: run.completionReason,
            broadcastDependency: run.broadcastDependency,
            checkpoint: run.checkpoint,
            result: run.result,
            ...("error" in run ? { error: run.error } : {}),
          },
        })
        .where(eq(runs.id, run.id))
        .run();
      if (
        run.communityCall &&
        run.status !== "queued" &&
        run.status !== "running" &&
        run.status !== "waiting"
      )
        yield* settleAppCooldown(store.orm, run);
      if (previous?.observed && !run.dryRun && run.log.length) {
        // Persisted transitions also settle waiting/cancelled steps outside the runner.
        const prior = yield* store.orm
          .select({
            index: runSteps.index,
            status: sql<
              AutomationRun["log"][number]["status"]
            >`json_extract(${runSteps.json}, '$.status')`,
          })
          .from(runSteps)
          .where(eq(runSteps.runId, run.id));
        const statuses = new Map(prior.map((r) => [r.index, r.status]));
        for (const entry of run.log) {
          const source = run.sources?.[entry.index];
          if (source)
            yield* publishStep(
              store.orm,
              run.id,
              {
                actionId: run.automationId,
                revision: run.revision,
                owner: source.automationId,
                stepId: source.stepId,
              },
              entry,
              statuses.get(entry.index),
            );
        }
      }
      if (previous)
        yield* appendActionLifecycle(store.orm, run, previous.status);
      if (run.log.length)
        yield* store.orm
          .insert(runSteps)
          .values(
            run.log.map((entry) => ({
              runId: run.id,
              index: entry.index,
              json: entry,
            })),
          )
          .onConflictDoUpdate({
            target: [runSteps.runId, runSteps.index],
            set: { json: sql`excluded.json` },
          })
          .run();
    });
  const putRun = (run: AutomationRun) =>
    Effect.gen(function* () {
      yield* persistRun(run);
      if (
        run.status !== "queued" &&
        run.status !== "running" &&
        run.status !== "waiting"
      )
        yield* pruneHistory;
    });
  // Clear only unstarted, non-preview runs. Publish each transition and settle
  // any reserved credits within the caller transaction. Prune once per batch.
  const cancelPending = (queue: string | undefined) =>
    Effect.gen(function* () {
      const pending = yield* store.orm
        .select({ run: runs.json })
        .from(runs)
        .where(queuedProductionRuns(queue))
        .orderBy(runs.created, runs.id);
      const now = Date.now();
      for (const { run } of pending)
        yield* persistRun({
          ...run,
          status: "cancelled",
          cancelRequested: true,
          updatedAt: now,
          finishedAt: now,
        });
      if (pending.length) yield* pruneHistory;
      return pending.length;
    });
  const logStep = (
    id: string,
    index: number,
    type: string,
    status: AutomationRun["log"][number]["status"],
    message: string,
    details: Partial<
      Pick<
        AutomationRun["log"][number],
        | "resolved"
        | "before"
        | "after"
        | "output"
        | "level"
        | "selection_draw"
        | "prepared"
        | "progress"
        | "scriptCalls"
      >
    > = {},
  ) =>
    workflow(
      store.orm.transaction(() =>
        Effect.gen(function* () {
          const run = yield* store.orm
            .select({ status: runs.status, source: observedStep(index) })
            .from(runs)
            .where(eq(runs.id, id))
            .get();
          if (!run || run.status !== "running")
            throw err("Run is no longer running");
          const previous = yield* store.orm
            .select()
            .from(runSteps)
            .where(and(eq(runSteps.runId, id), eq(runSteps.index, index)))
            .get();
          const now = Date.now();
          const entry: AutomationRun["log"][number] = {
            ...previous?.json,
            ...details,
            index,
            type,
            status,
            message: assertAutomationRuntimeText(message),
            at: now,
            startedAt: previous?.json.startedAt ?? now,
            ...(status !== "running" && status !== "waiting"
              ? { finishedAt: now }
              : {}),
          };
          yield* publishStep(
            store.orm,
            id,
            run.source,
            entry,
            previous?.json.status,
          );
          yield* store.orm
            .insert(runSteps)
            .values({ runId: id, index, json: entry })
            .onConflictDoUpdate({
              target: [runSteps.runId, runSteps.index],
              set: { json: entry },
            })
            .run();
          yield* store.orm
            .update(runs)
            .set({
              progress: sql`json_set(${runs.progress}, '$.updatedAt', ${now})`,
            })
            .where(eq(runs.id, id))
            .run();
        }),
      ),
    );
  const cancelled = (id: string) =>
    workflow(
      store.orm
        .select({
          status: runs.status,
          requested:
            sql<number>`coalesce(json_extract(${runs.progress}, '$.cancelRequested'),json_extract(${runs.json}, '$.cancelRequested'))`.mapWith(
              Number,
            ),
        })
        .from(runs)
        .where(eq(runs.id, id))
        .get()
        .pipe(
          Effect.map(
            (run) => !run || Boolean(run.requested) || run.status !== "running",
          ),
        ),
    );
  const retrying = new Set<string>();
  const finish = (
    id: string,
    status: "completed" | "cancelled" | "failed" | "interrupted",
    error = "",
    completionReason: "finished" | "stop" | "condition" = "finished",
    result?: AutomationRun["result"],
    broadcastDependency?: AutomationRun["broadcastDependency"],
  ) =>
    workflow(
      store.orm.transaction(() =>
        Effect.gen(function* () {
          const run = yield* getRun(id);
          if (!run || run.status !== "running") return;
          const next =
            status === "failed" || status === "interrupted"
              ? {
                  ...run,
                  status,
                  error: error.slice(0, 2000),
                  updatedAt: Date.now(),
                }
              : { ...run, status, updatedAt: Date.now() };
          yield* putRun({
            ...next,
            checkpoint: null,
            ...(result ? { result } : {}),
            ...(broadcastDependency ? { broadcastDependency } : {}),
            log:
              status === "cancelled"
                ? next.log.map((entry) =>
                    entry.status === "running"
                      ? {
                          ...entry,
                          status: "cancelled" as const,
                          message: "Cancelled during this step",
                          finishedAt: Date.now(),
                        }
                      : entry,
                  )
                : next.log,
            finishedAt: Date.now(),
            ...(status === "completed" ? { completionReason } : {}),
          });
        }),
      ),
    ).pipe(
      // Re-read the guarded row on each attempt. Only settlement is safe to
      // retry here, never the step or a previously dispatched external call.
      Effect.tapError((error) =>
        Effect.sync(() => {
          if (error instanceof PersistenceError) retrying.add(id);
        }),
      ),
      Effect.retry({
        while: (error) => error instanceof PersistenceError,
        times: 3,
        schedule: Schedule.spaced("1 second"),
      }),
      Effect.ensuring(Effect.sync(() => retrying.delete(id))),
      Effect.mapError((error) =>
        error instanceof PersistenceError
          ? new TerminalWriteError({
              message:
                "Could not record the final action status. Check storage and restart Live to recover blocked queues. Verify external outcomes before running again.",
            })
          : error,
      ),
    );
  const summaryColumns = {
    id: runs.id,
    automationId: sql<string>`json_extract(${runs.json}, '$.automationId')`,
    name: sql<string>`json_extract(${runs.json}, '$.name')`,
    queue: runs.queue,
    status: runs.status,
    waitingType: sql<
      string | null
    >`json_extract(${runs.progress}, '$.checkpoint.type')`,
    revision: sql<number>`json_extract(${runs.json}, '$.revision')`.mapWith(
      Number,
    ),
    createdAt: runs.created,
    updatedAt:
      sql<number>`coalesce(json_extract(${runs.progress}, '$.updatedAt'),json_extract(${runs.json}, '$.updatedAt'))`.mapWith(
        Number,
      ),
    startedAt: sql<
      number | null
    >`json_extract(${runs.progress}, '$.startedAt')`.mapWith(Number),
    finishedAt: sql<
      number | null
    >`json_extract(${runs.progress}, '$.finishedAt')`.mapWith(Number),
    dryRun: sql`json_extract(${runs.json}, '$.dryRun')`.mapWith(Boolean),
    bypassQueue:
      sql`coalesce(json_extract(${runs.json}, '$.bypassQueue'),0)`.mapWith(
        Boolean,
      ),
    cancelRequested:
      sql`coalesce(json_extract(${runs.progress}, '$.cancelRequested'),json_extract(${runs.json}, '$.cancelRequested'))`.mapWith(
        Boolean,
      ),
    stepCount: sql<number>`json_array_length(${runs.json}, '$.steps')`.mapWith(
      Number,
    ),
    currentStep: sql<string | null>`(
      SELECT json_object('index',${runSteps.index},'type',json_extract(${runSteps.json},'$.type'),'status',json_extract(${runSteps.json},'$.status'))
      FROM ${runSteps} WHERE ${runSteps.runId} = ${runs.id}
      ORDER BY (json_extract(${runSteps.json},'$.status') = 'running') DESC,${runSteps.index} DESC LIMIT 1
    )`.mapWith((value: string | null): AutomationRunSummary["currentStep"] =>
      value === null
        ? undefined
        : (JSON.parse(value) as AutomationRunSummary["currentStep"]),
    ),
  };
  const summarize = (
    row: Omit<
      AutomationRunSummary,
      "startedAt" | "finishedAt" | "currentStep"
    > & {
      waitingType?: string | null;
      startedAt: number | null;
      finishedAt: number | null;
      currentStep: AutomationRunSummary["currentStep"] | null;
    },
  ): AutomationRunSummary => {
    const { waitingType: _waitingType, ...summary } = row;
    return {
      ...summary,
      startedAt: row.startedAt ?? undefined,
      finishedAt: row.finishedAt ?? undefined,
      currentStep: row.currentStep ?? undefined,
    };
  };
  const historyPage = (before?: { createdAt: number; id: string }) =>
    Effect.gen(function* () {
      const rows = yield* store.orm
        .select(summaryColumns)
        .from(runs)
        .where(
          and(
            inArray(runs.status, terminalRunStatuses),
            before
              ? or(
                  lt(runs.created, before.createdAt),
                  and(
                    eq(runs.created, before.createdAt),
                    lt(runs.id, before.id),
                  ),
                )
              : undefined,
          ),
        )
        .orderBy(desc(runs.created), desc(runs.id))
        .limit(101);
      const page = rows.slice(0, 100);
      const last = page.at(-1);
      return {
        runs: page.map(summarize),
        next:
          rows.length > 100 && last
            ? { createdAt: last.createdAt, id: last.id }
            : null,
      };
    });
  const status = (id: string) =>
    workflow(
      store.orm
        .select({ status: runs.status })
        .from(runs)
        .where(eq(runs.id, id))
        .get()
        .pipe(Effect.map((row) => row?.status)),
    );
  return {
    get retryingFinish() {
      return retrying.size > 0;
    },
    status,
    getRun,
    putRun,
    cancelPending,
    pruneHistory,
    logStep,
    cancelled,
    finish,
    summaryColumns,
    summarize,
    historyPage,
  };
}
export type AutomationRunStore = ReturnType<typeof automationRunStore>;
