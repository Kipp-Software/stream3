import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import * as Effect from "effect/Effect";
import {
  and,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  sql,
  sum,
} from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { alertTiming } from "@stream3/contracts/editor/motion";
import {
  layerVisible,
  matchesAlert,
  type Activity,
  type Overlay,
  type AlertPlayback,
} from "@stream3/contracts";
import {
  alertDeliveries as deliveries,
  alertDeliveryHistory as history,
  alertPlaybackControl as control,
} from "./alert-schema.ts";
import { RequestError } from "@stream3/workflows/errors";
import { workflow } from "@stream3/workflows";

export const alertCapacity = {
  pending: 4096,
  perLayer: 512,
  bytes: 32 * 1024 * 1024,
  history: 1024,
} as const;
type Delivery = typeof deliveries.$inferSelect;

/** Runs inside the event transaction. Activity history is never the delivery queue. */
export function enqueueAlerts(
  orm: EffectSQLiteNodeDatabase,
  publications: readonly Overlay[],
  events: readonly Activity[],
) {
  return Effect.gen(function* () {
    const candidates = publications.flatMap((overlay) =>
      overlay.layers
        .filter(
          (layer) => layer.kind === "alert" && layerVisible(overlay, layer),
        )
        .map((layer) => ({ overlayId: overlay.id, layer })),
    );
    const pending: (typeof deliveries.$inferInsert)[] = [];
    let incomingBytes = 0;
    for (const event of events)
      for (const { overlayId, layer } of candidates) {
        if (
          // Action-owned layers never consume the provider event automatically.
          // Explicit targeting still passes the published event/source/condition filter.
          (layer.alert?.playback === "actions" &&
            (!event.test || !event.targetOverlayId || !event.targetLayerId)) ||
          (event.targetOverlayId && event.targetOverlayId !== overlayId) ||
          (event.targetLayerId && event.targetLayerId !== layer.id) ||
          !matchesAlert(event, layer.alert ?? { event: "all" })
        )
          continue;
        const id = randomUUID();
        const payload = { id, overlayId, layer, event, ...alertTiming(layer) };
        const bytes = Buffer.byteLength(JSON.stringify(payload));
        incomingBytes += bytes;
        if (
          pending.length >= alertCapacity.pending ||
          incomingBytes > alertCapacity.bytes
        )
          throw new RequestError(
            "Alert playback capacity reached. Drain or clear playback before retrying delivery.",
            503,
          );
        pending.push({ id, overlayId, layerId: layer.id, payload, bytes });
      }
    if (!pending.length) return;
    const [total] = yield* orm
      .select({ n: count(), bytes: sum(deliveries.bytes) })
      .from(deliveries);
    const lanes = yield* orm
      .select({
        overlayId: deliveries.overlayId,
        layerId: deliveries.layerId,
        n: count(),
      })
      .from(deliveries)
      .groupBy(deliveries.overlayId, deliveries.layerId);
    const sizes = new Map(
      lanes.map((lane) => [
        JSON.stringify([lane.overlayId, lane.layerId]),
        lane.n,
      ]),
    );
    for (const item of pending) {
      const key = JSON.stringify([item.overlayId, item.layerId]);
      const size = (sizes.get(key) ?? 0) + 1;
      if (size > alertCapacity.perLayer)
        throw new RequestError(
          "Alert layer queue is full. Drain or clear playback before retrying delivery.",
          503,
        );
      sizes.set(key, size);
    }
    if (
      total.n + pending.length > alertCapacity.pending ||
      Number(total.bytes ?? 0) +
        pending.reduce((n, item) => n + item.bytes, 0) >
        alertCapacity.bytes
    )
      throw new RequestError(
        "Alert playback capacity reached. Drain or clear playback before retrying delivery.",
        503,
      );
    // Keep below SQLite's bound-parameter limit, including fan-out bursts.
    for (let offset = 0; offset < pending.length; offset += 100)
      yield* orm.insert(deliveries).values(pending.slice(offset, offset + 100));
  });
}

/** One durable FIFO per published layer. All renderers mirror the same timeline. */
export function alertQueue(
  orm: EffectSQLiteNodeDatabase,
  readPublications: () => Effect.Effect<readonly Overlay[], unknown>,
  now = Date.now,
) {
  const finish = (
    rows: Delivery[],
    outcome: typeof history.$inferInsert.outcome,
  ) =>
    Effect.gen(function* () {
      for (let offset = 0; offset < rows.length; offset += 100) {
        const chunk = rows.slice(offset, offset + 100);
        yield* orm.insert(history).values(
          chunk.map((row) => ({
            sequence: row.sequence,
            id: row.id,
            overlayId: row.overlayId,
            layerId: row.layerId,
            outcome,
            finishedAt: now(),
          })),
        );
        yield* orm.delete(deliveries).where(
          inArray(
            deliveries.sequence,
            chunk.map((row) => row.sequence),
          ),
        );
      }
      if (rows.length) {
        const keep = orm
          .select({ sequence: history.sequence })
          .from(history)
          .orderBy(desc(history.finishedAt), desc(history.sequence))
          .limit(alertCapacity.history);
        yield* orm
          .delete(history)
          .where(sql`${history.sequence} not in (${keep})`);
      }
    });
  const heads = () =>
    orm
      .select()
      .from(deliveries)
      .where(
        inArray(
          deliveries.sequence,
          orm
            .select({ sequence: sql<number>`min(${deliveries.sequence})` })
            .from(deliveries)
            .groupBy(deliveries.overlayId, deliveries.layerId),
        ),
      )
      .orderBy(deliveries.sequence);
  const retire = () =>
    Effect.gen(function* () {
      let changed = false;
      const publications = yield* readPublications();
      const valid = new Set(
        publications.flatMap((overlay) =>
          overlay.layers
            .filter(
              (layer) => layer.kind === "alert" && layerVisible(overlay, layer),
            )
            .map((layer) => JSON.stringify([overlay.id, layer.id])),
        ),
      );
      for (const head of yield* heads()) {
        if (!valid.has(JSON.stringify([head.overlayId, head.layerId]))) {
          yield* finish(
            yield* orm
              .select()
              .from(deliveries)
              .where(
                and(
                  eq(deliveries.overlayId, head.overlayId),
                  eq(deliveries.layerId, head.layerId),
                ),
              ),
            "retired",
          );
          changed = true;
        }
      }
      return changed;
    });
  return {
    retire: () => workflow(orm.transaction(retire)),
    recover: () =>
      workflow(
        orm.transaction(() =>
          Effect.gen(function* () {
            yield* finish(
              yield* orm
                .select()
                .from(deliveries)
                .where(isNotNull(deliveries.startedAt)),
              "interrupted",
            );
          }),
        ),
      ),
    tick: () =>
      workflow(
        orm.transaction(() =>
          Effect.gen(function* () {
            const settings = (yield* orm.select().from(control).get())!;
            let changed = yield* retire();
            const currentHeads = yield* heads();
            for (const head of currentHeads) {
              if (
                settings.pausedAt === null &&
                head.startedAt !== null &&
                now() >=
                  head.startedAt +
                    head.payload.entranceMs +
                    head.payload.holdMs +
                    head.payload.exitMs
              ) {
                yield* finish([head], "completed");
                changed = true;
              }
            }
            const nextHeads = changed ? yield* heads() : currentHeads;
            let deadline: number | null = null;
            if (settings.pausedAt === null)
              for (const head of nextHeads) {
                const startedAt = head.startedAt ?? now();
                if (head.startedAt === null) {
                  yield* orm
                    .update(deliveries)
                    .set({ startedAt })
                    .where(eq(deliveries.sequence, head.sequence));
                  changed = true;
                }
                const end =
                  startedAt +
                  head.payload.entranceMs +
                  head.payload.holdMs +
                  head.payload.exitMs;
                deadline = deadline === null ? end : Math.min(deadline, end);
              }
            return {
              changed,
              waitMs: deadline === null ? null : Math.max(1, deadline - now()),
            };
          }),
        ),
      ),
    pause: (paused: boolean) =>
      workflow(
        orm.transaction(() =>
          Effect.gen(function* () {
            const settings = (yield* orm.select().from(control).get())!;
            if (paused === (settings.pausedAt !== null)) return;
            if (!paused)
              yield* orm
                .update(deliveries)
                .set({
                  startedAt: sql`${deliveries.startedAt} + ${Math.max(0, now() - settings.pausedAt!)}`,
                })
                .where(isNotNull(deliveries.startedAt));
            yield* orm
              .update(control)
              .set({ pausedAt: paused ? now() : null })
              .where(eq(control.id, 1));
          }),
        ),
      ),
    clear: () =>
      workflow(
        orm.transaction(() =>
          Effect.gen(function* () {
            yield* finish(yield* orm.select().from(deliveries), "cleared");
            yield* orm
              .update(control)
              .set({ clearedThrough: now() })
              .where(eq(control.id, 1));
          }),
        ),
      ),
    snapshot: (overlayId?: string) =>
      workflow(
        orm.transaction(() =>
          Effect.gen(function* () {
            const settings = (yield* orm.select().from(control).get())!;
            const scope = overlayId
              ? eq(deliveries.overlayId, overlayId)
              : undefined;
            const [pending] = yield* orm
              .select({ n: count() })
              .from(deliveries)
              .where(scope);
            const active = yield* orm
              .select()
              .from(deliveries)
              .where(and(scope, isNotNull(deliveries.startedAt)));
            const [interrupted] = yield* orm
              .select({ n: count() })
              .from(history)
              .where(
                and(
                  eq(history.outcome, "interrupted"),
                  overlayId ? eq(history.overlayId, overlayId) : undefined,
                ),
              );
            return {
              error: null,
              paused: settings.pausedAt !== null,
              clearedThrough: settings.clearedThrough,
              pending: pending.n - active.length,
              interrupted: interrupted.n,
              active: active.map((row) => ({
                ...row.payload,
                startedAt: row.startedAt!,
              })),
            } satisfies AlertPlayback;
          }),
        ),
      ),
  };
}
