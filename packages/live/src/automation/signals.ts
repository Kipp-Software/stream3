import * as Effect from "effect/Effect";
import { and, asc, count, eq, gt, isNull, lt, sql } from "drizzle-orm";
import type {
  AutomationRun,
  AutomationStep,
  AutomationRuntimeFields,
  AutomationContextSnapshot,
} from "@stream3/contracts";
import type { EventResources } from "../event-resources.ts";
import type { AutomationRunStore } from "./run-store.ts";
import {
  automationSignals as signals,
  automationRuns as runs,
} from "./schema.ts";
import { workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
export const signalLimits = {
  rows: 1024,
  bytes: 4 * 1024 * 1024,
  payloadBytes: 64 * 1024,
  retentionMs: 900000,
};
export type SignalOutcome =
  | { type: "received"; fields: AutomationRuntimeFields }
  | { type: "waiting" }
  | { type: "emitted"; delivered: boolean };
type SignalStep = Extract<AutomationStep, { type: "signal" }>;
/** One durable FIFO mailbox owner. All matching, consumption and waiter updates share the run transaction. */
export function automationSignals(
  store: EventResources,
  runStore: Pick<AutomationRunStore, "getRun" | "putRun">,
  notify: () => void,
) {
  const { getRun, putRun } = runStore;
  return (
    run: AutomationRun,
    index: number,
    step: SignalStep,
    context: AutomationContextSnapshot,
    options?: { inlineIdentity: string; cleanup?: boolean },
  ) =>
    workflow(
      store.orm.transaction(() =>
        Effect.tap(
          Effect.gen(function* () {
            const now = Date.now();
            const op = step.operation;
            if (!op.name.trim())
              throw new RequestError("Give the signal a name", 422);
            const latest = yield* getRun(run.id);
            if (options?.cleanup) {
              if (
                latest?.status === "running" &&
                latest.checkpoint &&
                "inlineIdentity" in latest.checkpoint &&
                latest.checkpoint.inlineIdentity === options.inlineIdentity
              )
                yield* putRun({
                  ...latest,
                  checkpoint: undefined,
                  updatedAt: now,
                });
              return { type: "emitted", delivered: false } as const;
            }
            if (
              !latest ||
              latest.status !== "running" ||
              latest.cancelRequested
            )
              throw new RequestError(
                "Run cancelled before signal admission",
                409,
              );
            yield* store.orm.delete(signals).where(lt(signals.expires, now));
            const id = options?.inlineIdentity ?? `${run.id}:${index}`;
            if (op.type === "emit") {
              const existing = yield* store.orm
                .select()
                .from(signals)
                .where(eq(signals.id, id))
                .get();
              if (existing)
                return {
                  type: "emitted",
                  delivered: existing.consumedBy !== null,
                } as const;
              const bytes = new TextEncoder().encode(
                JSON.stringify(op.fields),
              ).byteLength;
              if (bytes > signalLimits.payloadBytes)
                throw new RequestError("Signal payload exceeds 64 KiB", 422);
              const usage = yield* store.orm
                .select({
                  rows: count(),
                  bytes: sql<number>`coalesce(sum(${signals.bytes}),0)`.mapWith(
                    Number,
                  ),
                })
                .from(signals)
                .get();
              if (
                (usage?.rows ?? 0) >= signalLimits.rows ||
                (usage?.bytes ?? 0) + bytes > signalLimits.bytes
              )
                throw new RequestError(
                  "Signal mailbox is full (1024 signals or 4 MiB); wait for retained signals to expire",
                  503,
                );
              const waiting = yield* store.orm
                .select({ id: runs.id })
                .from(runs)
                .where(
                  and(
                    sql`(${runs.status} = 'waiting' OR (${runs.status} = 'running' AND json_extract(${runs.progress}, '$.checkpoint.inlineIdentity') IS NOT NULL))`,
                    sql`coalesce(json_extract(${runs.progress}, '$.cancelRequested'), 0) != 1`,
                    sql`json_extract(${runs.progress}, '$.checkpoint.type') = 'signal'`,
                    sql`json_extract(${runs.progress}, '$.checkpoint.name') = ${op.name}`,
                    sql`json_extract(${runs.progress}, '$.checkpoint.correlation') = ${op.correlation}`,
                    sql`json_extract(${runs.progress}, '$.checkpoint.deadline') >= ${now}`,
                    sql`json_extract(${runs.progress}, '$.checkpoint.outcome') IS NULL`,
                  ),
                )
                .orderBy(
                  sql`json_extract(${runs.progress}, '$.checkpoint.order')`,
                  asc(runs.created),
                  sql`rowid`,
                )
                .limit(1)
                .get();
              const waiter = waiting ? yield* getRun(waiting.id) : null;
              const checkpoint = waiter?.checkpoint;
              const matched =
                waiter &&
                checkpoint &&
                "type" in checkpoint &&
                checkpoint.type === "signal";
              if (!matched && op.queue === false)
                return { type: "emitted", delivered: false } as const;
              yield* store.orm.insert(signals).values({
                id,
                name: op.name,
                correlation: op.correlation,
                created: now,
                expires: now + signalLimits.retentionMs,
                fields: op.fields,
                bytes,
                consumedBy: matched
                  ? (checkpoint.inlineIdentity ??
                    `${waiter.id}:${checkpoint.index}`)
                  : null,
              });
              if (matched)
                yield* putRun({
                  ...waiter,
                  checkpoint: {
                    ...checkpoint,
                    outcome: { receivedAt: now, fields: op.fields },
                  },
                  updatedAt: now,
                });
              return { type: "emitted", delivered: !!matched } as const;
            }
            const previous =
              latest.checkpoint?.index === index &&
              "type" in latest.checkpoint &&
              latest.checkpoint.type === "signal" &&
              latest.checkpoint.inlineIdentity === options?.inlineIdentity
                ? latest.checkpoint
                : null;
            if (
              previous &&
              "type" in previous &&
              previous.type === "signal" &&
              previous.index === index
            ) {
              if (previous.outcome) {
                if (previous.outcome.receivedAt > previous.deadline)
                  throw new RequestError(
                    "Signal arrived after the wait deadline",
                    409,
                  );
                return {
                  type: "received",
                  fields: previous.outcome.fields,
                } as const;
              }
              if (previous.deadline <= now)
                throw new RequestError(`Signal ${op.name} timed out`, 408);
            }
            const consumed = yield* store.orm
              .select()
              .from(signals)
              .where(eq(signals.consumedBy, id))
              .get();
            if (consumed) {
              if (
                consumed.name !== op.name ||
                consumed.correlation !== op.correlation
              )
                throw new RequestError(
                  "Signal wait identity was reused with a different mailbox",
                  409,
                );
              return { type: "received", fields: consumed.fields } as const;
            }
            const available = yield* store.orm
              .select()
              .from(signals)
              .where(
                and(
                  eq(signals.name, op.name),
                  eq(signals.correlation, op.correlation),
                  gt(signals.expires, now),
                  isNull(signals.consumedBy),
                ),
              )
              .orderBy(asc(signals.created), sql`rowid`)
              .limit(1)
              .get();
            if (available) {
              yield* store.orm
                .update(signals)
                .set({ consumedBy: id })
                .where(eq(signals.id, available.id));
              return { type: "received", fields: available.fields } as const;
            }
            if (previous) return { type: "waiting" } as const;
            const sequence = yield* store.orm
              .select({
                order:
                  sql<number>`coalesce(max(json_extract(${runs.progress}, '$.checkpoint.order')),0) + 1`.mapWith(
                    Number,
                  ),
              })
              .from(runs)
              .get();
            const checkpoint = {
              type: "signal" as const,
              inlineIdentity: options?.inlineIdentity,
              order: sequence?.order ?? 1,
              registeredAt: now,
              index,
              name: op.name,
              correlation: op.correlation,
              deadline: now + op.timeoutMs,
              context,
            };
            yield* putRun({
              ...latest,
              status: options ? "running" : "waiting",
              checkpoint,
              updatedAt: now,
              log: options
                ? latest.log
                : latest.log.map((log) =>
                    log.index === index
                      ? {
                          ...log,
                          status: "waiting" as const,
                          message: `Waiting for signal ${op.name}`,
                          resolved: step,
                        }
                      : log,
                  ),
            });
            return { type: "waiting" } as const;
          }),
          (outcome) =>
            options && outcome.type === "waiting"
              ? Effect.void
              : store.orm.$client.afterCommit(Effect.sync(notify)),
        ),
      ),
    );
}
