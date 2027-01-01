import { defineCatalog, catalogSchema } from "./automation-catalog-core";
import * as Schema from "effect/Schema";
const count = (max = 256) =>
  Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 0, maximum: max }),
  );
const text = (max: number) =>
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(max));
export const AutomationMutationProgressSchema = Schema.Struct({
  selected_count: count(),
  acknowledged_count: count(),
  rejected_count: count(),
  uncertain_count: count(1),
  unattempted_count: count(),
}).check(
  Schema.makeFilter(
    (value) =>
      value.selected_count ===
      value.acknowledged_count +
        value.rejected_count +
        value.uncertain_count +
        value.unattempted_count,
    { message: "Mutation progress must account for every selected item." },
  ),
);
export type AutomationMutationProgress =
  typeof AutomationMutationProgressSchema.Type;
export const ObsVisibilityPlanSchema = Schema.Struct({
  container_uuid: text(200),
  selection_draw: Schema.optional(
    Schema.Number.check(
      Schema.isFinite(),
      Schema.isGreaterThanOrEqualTo(0),
      Schema.isLessThan(1),
    ),
  ),
  items: Schema.Array(
    Schema.Struct({
      scene_item_id: count(Number.MAX_SAFE_INTEGER),
      source_uuid: text(200),
      source_name: text(2000),
    }),
  ).check(Schema.isMaxLength(256)),
}).check(
  Schema.makeFilter(
    (plan) => plan.selection_draw === undefined || plan.items.length <= 1,
    { message: "Random visibility selects at most one placement." },
  ),
  Schema.makeFilter(
    (plan) =>
      new Set(plan.items.map((item) => item.scene_item_id)).size ===
      plan.items.length,
    { message: "Selected scene item IDs must be unique." },
  ),
);
export type ObsVisibilityPlan = typeof ObsVisibilityPlanSchema.Type;
export function automationObsVisibilitySchemas(draft: boolean) {
  const name = draft ? Schema.String.check(Schema.isMaxLength(200)) : text(200);
  const target = Schema.Union([
    Schema.Struct({ type: Schema.Literal("scene"), scene: name }),
    Schema.Struct({
      type: Schema.Literal("group"),
      scene: name,
      group: name,
    }),
  ]);
  return defineCatalog({
    "hide-sources": Schema.Struct({
      type: Schema.Literal("hide-sources"),
      target,
    }),
    "random-source-visible": Schema.Struct({
      type: Schema.Literal("random-source-visible"),
      target,
    }),
  });
}
export type AutomationObsVisibility = Schema.Schema.Type<
  ReturnType<typeof automationObsVisibilitySchema>
>;
/** Maximum scalar result cost, reserved before any provider preparation. */
export const visibilityResultCapacity = {
  changed: false,
  selected_count: 256,
  acknowledged_count: 256,
  rejected_count: 256,
  uncertain_count: 1,
  unattempted_count: 256,
};
export function visibilityResult(selected: number) {
  return {
    changed: selected > 0,
    selected_count: selected,
    acknowledged_count: selected,
    rejected_count: 0,
    uncertain_count: 0,
    unattempted_count: 0,
  };
}

/** Worst escaped JSON byte cost; never returned as a provider result. */
export const randomVisibilityResultCapacity = {
  ...visibilityResult(1),
  selected_source_name: "\u0000".repeat(2000),
  selected_source_uuid: "\u0000".repeat(200),
  selected_scene_item_id: Number.MAX_SAFE_INTEGER,
};
export function visibilityPlanResult(plan: ObsVisibilityPlan) {
  const result = visibilityResult(plan.items.length);
  if (plan.selection_draw === undefined) return result;
  const selected = plan.items[0];
  return {
    ...result,
    selected_source_name: selected?.source_name ?? null,
    selected_source_uuid: selected?.source_uuid ?? null,
    selected_scene_item_id: selected?.scene_item_id ?? null,
  };
}

export const automationObsVisibilitySchema = (draft: boolean) =>
  catalogSchema(automationObsVisibilitySchemas(draft));
