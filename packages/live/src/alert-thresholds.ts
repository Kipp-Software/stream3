import * as Effect from "effect/Effect";
import { workflow, type Workflow } from "@stream3/workflows";
import { eq } from "drizzle-orm";
import { alertThresholds } from "./event-schema.ts";
import { randomUUID } from "node:crypto";
import {
  evaluateExpression,
  layerVisible,
  thresholdIdentity,
  type MetricsSnapshot,
  type Overlay,
} from "@stream3/contracts";
import type { EventResources } from "./event-resources.ts";
import type { ActivityBatch } from "./activity-journal.ts";
import { loadSnapshot } from "./metrics/snapshot.ts";

export const hasThreshold = (overlay: Overlay) =>
  overlay.layers.some(
    (layer) => layer.kind === "alert" && layer.alert?.event === "threshold",
  );

export const publishMetricThresholds = Effect.fn(function* (
  db: EventResources["orm"],
  overlay: Overlay,
  at: number,
) {
  if (!hasThreshold(overlay)) return;
  const { snapshot } = yield* loadSnapshot(db, at);
  yield* updateAlertThresholds(db, [overlay], snapshot, at);
});

/** Persist the crossing receipt with activity. A first observation establishes a baseline. */
export function evaluateAlertThresholds(
  store: EventResources,
  snapshot: MetricsSnapshot,
  now = Date.now(),
  draft?: ActivityBatch,
): Workflow<void> {
  if (!draft)
    return store.events.transaction((state) =>
      evaluateAlertThresholds(store, snapshot, now, state),
    );
  return updateAlertThresholds(
    store.orm,
    draft.publications,
    snapshot,
    now,
    draft.append,
  );
}

/** Publication sets the baseline from fresh readings inside its own transaction.
 * Only a metric write with a journal draft can fire a crossing. */
function updateAlertThresholds(
  db: EventResources["orm"],
  overlays: readonly Overlay[],
  snapshot: MetricsSnapshot,
  now: number,
  append?: ActivityBatch["append"],
): Workflow<void> {
  return workflow(
    Effect.gen(function* () {
      const changes: {
        identity: string;
        above: boolean;
        fired: boolean;
        event?: Parameters<ActivityBatch["append"]>[0];
      }[] = [];
      for (const overlay of overlays) {
        for (const layer of overlay.layers) {
          const rule = layer.alert?.threshold;
          if (
            layer.kind !== "alert" ||
            layer.alert?.event !== "threshold" ||
            !rule ||
            !layerVisible(overlay, layer)
          )
            continue;
          const value = evaluateExpression(rule.expression, (name) => {
            const variable = snapshot.variables[name];
            if (variable) return variable;
            const metric = snapshot.metrics[name];
            return metric
              ? {
                  value: metric.value,
                  status: metric.status,
                  error: null,
                }
              : {
                  value: null,
                  status: "unavailable",
                  error: "Unknown reference",
                };
          });
          if (
            value.status !== "fresh" ||
            value.error ||
            typeof value.value !== "number"
          )
            continue;
          const identity = JSON.stringify([
            overlay.id,
            layer.id,
            thresholdIdentity(rule),
          ]);
          const previous = yield* db
            .select()
            .from(alertThresholds)
            .where(eq(alertThresholds.identity, identity))
            .get();
          const above = value.value >= rule.value;
          const fire =
            append &&
            previous &&
            !previous.above &&
            above &&
            (rule.repeat === "crossing" || !previous.fired);
          if (!previous || !!previous.above !== above)
            changes.push({
              identity,
              above,
              fired: !!previous?.fired || !!fire,
              event: fire
                ? {
                    id: randomUUID(),
                    type: "threshold",
                    name: layer.name,
                    detail: `${rule.expression} reached ${rule.value}`,
                    createdAt: new Date(now).toISOString(),
                    test: false,
                    origin: "threshold",
                    targetLayerId: layer.id,
                    targetOverlayId: overlay.id,
                    thresholdKey: thresholdIdentity(rule),
                    fields: {
                      current: value.value,
                      target: rule.value,
                    },
                  }
                : undefined,
            });
        }
      }
      if (!changes.length) return;
      for (const { identity, above, fired, event } of changes) {
        const values = { identity, above, fired };
        yield* db.insert(alertThresholds).values(values).onConflictDoUpdate({
          target: alertThresholds.identity,
          set: values,
        });
        if (append && event) yield* append(event);
      }
    }),
  );
}
