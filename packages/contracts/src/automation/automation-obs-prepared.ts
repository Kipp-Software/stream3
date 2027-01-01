import { ObsInputSettingsPlanSchema } from "./automation-obs-input-settings";
import { ObsStatePlanSchema, obsStatePlanResult } from "./automation-obs-state";
import * as Schema from "effect/Schema";
import {
  ObsVisibilityPlanSchema,
  visibilityPlanResult,
} from "./automation-obs-visibility";
import {
  ObsFilterPlanSchema,
  obsFilterPlanResult,
} from "./automation-obs-filters";
/** Existing visibility records remain readable; filter identities use a distinct tagged member. */
export const ObsPreparedPlanSchema = Schema.Union([
  ObsVisibilityPlanSchema,
  ObsFilterPlanSchema,
  ObsStatePlanSchema,
  ObsInputSettingsPlanSchema,
]);
export type ObsPreparedPlan = typeof ObsPreparedPlanSchema.Type;
export function obsPreparedPlanResult(plan: ObsPreparedPlan) {
  return "kind" in plan
    ? plan.kind === "filters"
      ? obsFilterPlanResult(plan)
      : plan.kind === "input-settings"
        ? { confirmed: true, acknowledged: true }
        : obsStatePlanResult(plan)
    : visibilityPlanResult(plan);
}
