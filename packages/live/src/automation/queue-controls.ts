import {
  automationHostCatalogLimits,
  type AutomationQueue,
  type AutomationRuntimeFields,
  type CoreControlOperation,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";
import type { Workflow } from "@stream3/workflows";
import { and, asc, count, eq, sql } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import * as Effect from "effect/Effect";
import { automationEventIntents as intents } from "../event-schema.ts";
import { recordAutomationAdmission } from "./admission-diagnostics.ts";
import { coreQueueOrder } from "./core-control-schema.ts";
import { nextAutomationRunOrder } from "./queue-order.ts";
import { queuedProductionRuns, type AutomationRunStore } from "./run-store.ts";
import { automationQueues, automationRuns as runs } from "./schema.ts";

type QueueOperation = Extract<CoreControlOperation, { queue: string }>;
const fields = (value: AutomationRuntimeFields) => value;
const inQueue = (queue: string | undefined) =>
  queue === undefined
    ? undefined
    : sql`json_extract(${intents.payload}, '$.definition.definition.queue') = ${queue}`;
// Always run in the caller's transaction. A pending item is either a specific
// queued run or a durable admission sequence. Moving between them retires the
// previous identity, so a stale selection can never fall through to "next".
export function queueControls(
  orm: EffectSQLiteNodeDatabase,
  runStore: AutomationRunStore,
  admitIntent?: (
    intent: typeof intents.$inferSelect,
  ) => Workflow<string | null>,
) {
  const clearPending = (queue: string | undefined) =>
    Effect.gen(function* () {
      const cancelled = yield* runStore.cancelPending(queue);
      const staged = yield* orm
        .select()
        .from(intents)
        .where(inQueue(queue))
        .orderBy(asc(intents.sequence));
      for (const row of staged)
        yield* recordAutomationAdmission(
          orm,
          row.payload.definition.definition.id,
          row.payload.input,
          "cancelled-before-admission",
        );
      if (staged.length) yield* orm.delete(intents).where(inQueue(queue));
      return { affected: cancelled + staged.length };
    });
  const countPending = (queue: string) =>
    Effect.gen(function* () {
      const queuedRuns = yield* orm
        .select({ n: count() })
        .from(runs)
        .where(queuedProductionRuns(queue))
        .get();
      const intake = yield* orm
        .select({ n: count() })
        .from(intents)
        .where(inQueue(queue))
        .get();
      return {
        runCount: queuedRuns?.n ?? 0,
        total: (queuedRuns?.n ?? 0) + (intake?.n ?? 0),
      };
    });
  const execute = (op: QueueOperation) =>
    Effect.gen(function* () {
      const queue = op.queue;
      if (op.type === "queue-clear")
        return fields(yield* clearPending(queue === "*" ? undefined : queue));
      if (queue === "*")
        throw new RequestError(
          "All queues is available only when clearing pending actions",
          422,
        );
      if (
        op.type === "queue-pause" ||
        op.type === "queue-blocking" ||
        op.type === "queue-get"
      ) {
        const stored = yield* orm
          .select()
          .from(automationQueues)
          .where(eq(automationQueues.name, queue))
          .get();
        const settings: AutomationQueue = stored?.json ?? {
          name: queue,
          paused: false,
          concurrency: 1,
          revision: 0,
        };
        switch (op.type) {
          case "queue-get": {
            const { total } = yield* countPending(queue);
            return fields({
              name: queue,
              paused: settings.paused,
              blocking: settings.concurrency === 1,
              concurrency: settings.concurrency,
              pending: total,
            });
          }
          case "queue-pause":
          case "queue-blocking": {
            if (
              !stored &&
              (yield* orm.select().from(automationQueues)).length >=
                automationHostCatalogLimits.queues
            )
              throw new RequestError(
                `Use at most ${automationHostCatalogLimits.queues} queues`,
                422,
              );
            const next = {
              ...settings,
              revision: settings.revision + 1,
              ...(op.type === "queue-pause"
                ? {
                    paused:
                      op.state === "toggle"
                        ? !settings.paused
                        : op.state === "enabled",
                  }
                : {
                    concurrency: (
                      op.state === "toggle"
                        ? settings.concurrency !== 1
                        : op.state === "enabled"
                    )
                      ? 1
                      : 4,
                  }),
            };
            yield* orm
              .insert(automationQueues)
              .values({ name: queue, json: next })
              .onConflictDoUpdate({
                target: automationQueues.name,
                set: { json: next },
              });
            return fields({
              paused: next.paused,
              blocking: next.concurrency === 1,
              concurrency: next.concurrency,
            });
          }
        }
      }
      if (op.type === "queue-shuffle") {
        const staged = yield* orm
          .select()
          .from(intents)
          .where(inQueue(queue))
          .orderBy(asc(intents.sequence));
        if (staged.length) {
          if (!admitIntent)
            throw new RequestError("Queue admission owner is unavailable", 422);
          for (const intent of staged) yield* admitIntent(intent);
        }
        const pending = yield* orm
          .select({ id: runs.id })
          .from(runs)
          .where(queuedProductionRuns(queue));
        for (let i = pending.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [pending[i], pending[j]] = [pending[j], pending[i]];
        }
        const now = -1_000_000_000;
        for (const [index, row] of pending.entries())
          yield* orm
            .insert(coreQueueOrder)
            .values({ runId: row.id, rank: now + index, forced: false })
            .onConflictDoUpdate({
              target: coreQueueOrder.runId,
              set: { rank: now + index },
            });

        return fields({ affected: pending.length });
      }
      let itemId: string | undefined;
      if (op.type === "queue-force-item") itemId = op.itemId;
      else {
        const { runCount, total } = yield* countPending(queue);
        const page = (offset: number, limit: number) =>
          Effect.gen(function* () {
            const pending =
              offset >= runCount
                ? []
                : yield* orm
                    .select({
                      id: runs.id,
                      queuedAt: runs.created,
                      actionId: sql<string>`json_extract(${runs.json},'$.automationId')`,
                      revision:
                        sql<number>`json_extract(${runs.json},'$.revision')`.mapWith(
                          Number,
                        ),
                      name: sql<string>`json_extract(${runs.json},'$.name')`,
                    })
                    .from(runs)
                    .where(queuedProductionRuns(queue))
                    .orderBy(...nextAutomationRunOrder())
                    .limit(limit)
                    .offset(offset);
            const staged =
              limit === pending.length || total === runCount
                ? []
                : yield* orm
                    .select({
                      sequence: intents.sequence,
                      queuedAt:
                        sql<number>`json_extract(${intents.payload},'$.acceptedAt')`.mapWith(
                          Number,
                        ),
                      actionId: sql<string>`json_extract(${intents.payload},'$.definition.definition.id')`,
                      revision:
                        sql<number>`json_extract(${intents.payload},'$.definition.revision')`.mapWith(
                          Number,
                        ),
                      name: sql<string>`json_extract(${intents.payload},'$.definition.definition.name')`,
                    })
                    .from(intents)
                    .where(inQueue(queue))
                    .orderBy(asc(intents.sequence))
                    .limit(limit - pending.length)
                    .offset(Math.max(0, offset - runCount));
            return [
              ...pending.map(({ id, ...row }) => ({
                ...row,
                kind: "run",
                itemId: "run:" + id,
              })),
              ...staged.map(({ sequence, ...row }) => ({
                ...row,
                kind: "intent",
                itemId: "intent:" + sequence,
              })),
            ];
          });
        if (op.type === "queue-pending")
          return fields({
            items: yield* page(op.offset, op.limit),
            total,
            nextOffset:
              op.offset + op.limit < total ? op.offset + op.limit : null,
          });
        itemId = (yield* page(
          op.selection === "next" ? 0 : Math.floor(Math.random() * total),
          1,
        ))[0]?.itemId;
      }
      if (!itemId) return fields({ affected: 0 });
      const stale = () =>
        new RequestError(
          "Pending queue item changed. Refresh the queue and select it again.",
          409,
        );
      let runId: string | null;
      if (itemId.startsWith("run:")) {
        const selected = yield* orm
          .select({ id: runs.id })
          .from(runs)
          .where(and(queuedProductionRuns(queue), eq(runs.id, itemId.slice(4))))
          .get();
        if (!selected) throw stale();
        runId = selected.id;
      } else {
        const seq = Number(itemId.slice(7));
        if (!Number.isSafeInteger(seq) || seq < 1 || itemId !== "intent:" + seq)
          throw stale();
        const intent = yield* orm
          .select()
          .from(intents)
          .where(and(eq(intents.sequence, seq), inQueue(queue)))
          .get();
        if (!intent) throw stale();
        if (!admitIntent)
          throw new RequestError("Queue admission owner is unavailable", 422);
        runId = yield* admitIntent(intent);
      }
      if (!runId) return fields({ affected: 0 });
      const rank = -Date.now();
      yield* orm
        .insert(coreQueueOrder)
        .values({ runId, rank, forced: true })
        .onConflictDoUpdate({
          target: coreQueueOrder.runId,
          set: { rank, forced: true },
        });
      return fields({ affected: 1, runId });
    });
  return { execute, clearPending };
}
