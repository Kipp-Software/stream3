import type { AutomationFields } from "./automation";
import * as Schema from "effect/Schema";
const text = (max: number) =>
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(max));
export const ObsSourcePlacementSchema = Schema.Struct({
  container_kind: Schema.Literals(["scene", "group"]),
  container_uuid: text(200),
  container_name: text(2000),
  scene_item_id: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
  ),
});
const fields = {
  source_uuid: text(200),
  source_name: text(2000),
  initial: Schema.Boolean,
  desired: Schema.Boolean,
  writeNeeded: Schema.Boolean,
};
export const ObsStatePlanSchema = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("mute-state"),
    ...fields,
    placement: Schema.optional(ObsSourcePlacementSchema),
  }),
  Schema.Struct({
    kind: Schema.Literal("source-state"),
    ...fields,
    placement: ObsSourcePlacementSchema,
  }),
]).check(
  Schema.makeFilter(
    (plan) => plan.writeNeeded === (plan.initial !== plan.desired),
  ),
);
export type ObsStatePlan = typeof ObsStatePlanSchema.Type;
export function obsStatePlanResult(plan: ObsStatePlan): AutomationFields {
  const common = { acknowledged: plan.writeNeeded, changed: plan.writeNeeded };
  return plan.kind === "mute-state"
    ? { ...common, muted: plan.desired }
    : { ...common, visible: plan.desired };
}
