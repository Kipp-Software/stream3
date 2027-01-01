import type {
  Activity,
  AutomationRuntimeFields,
  Overlay,
} from "@stream3/contracts";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import { ActivityHandlers } from "./event-resources.ts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { enqueueAlerts } from "./alert-queue.ts";
import { applyWidgetEvents } from "./overlay-widgets.ts";
import {
  stageAutomationEvents,
  stageAutomationInputs,
} from "./automation/event-intake.ts";

/** Admission is sequential and shares the journal's writer, publication snapshot
 * and SQL transaction. A failure in any handler rejects the entire batch. */
export const stageActivity = Effect.fn(function* (
  db: EffectSQLiteNodeDatabase,
  publications: readonly Overlay[],
  added: readonly Activity[],
  conditions: AutomationRuntimeFields,
) {
  yield* enqueueAlerts(db, publications, added);
  yield* applyWidgetEvents(db, publications, added);
  yield* stageAutomationEvents(db, added, conditions);
});

export const activityHandlersLayer = Layer.succeed(ActivityHandlers, {
  stageActivity,
  stageInputs: stageAutomationInputs,
});
