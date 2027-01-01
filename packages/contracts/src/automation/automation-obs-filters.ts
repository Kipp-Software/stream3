import { defineCatalog, catalogSchema } from "./automation-catalog-core";
import * as Schema from "effect/Schema";
import { visibilityResult } from "./automation-obs-visibility";
const text = (max: number) =>
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(max));
const filter = Schema.Struct({
  filter_name: text(2000),
  filter_kind: text(200),
  observed_enabled: Schema.Boolean,
  desired_enabled: Schema.Boolean,
});
const parent = {
  kind: Schema.Literal("filters"),
  source_uuid: text(200),
  source_name: text(2000),
};
export const ObsFilterPlanSchema = Schema.Union([
  Schema.Struct({
    ...parent,
    mode: Schema.Literal("single"),
    filters: Schema.Array(filter).check(
      Schema.isMinLength(1),
      Schema.isMaxLength(1),
    ),
  }),
  Schema.Struct({
    ...parent,
    mode: Schema.Literal("all"),
    filters: Schema.Array(filter).check(Schema.isMaxLength(256)),
  }).check(
    Schema.makeFilter((plan) =>
      plan.filters.every(
        (item) => item.observed_enabled && !item.desired_enabled,
      ),
    ),
  ),
  Schema.Struct({
    ...parent,
    mode: Schema.Literal("random"),
    selection_draw: Schema.Number.check(
      Schema.isGreaterThanOrEqualTo(0),
      Schema.isLessThan(1),
    ),
    filters: Schema.Array(filter).check(Schema.isMaxLength(1)),
  }),
]).check(
  Schema.makeFilter(
    (plan) =>
      new Set(plan.filters.map((item) => item.filter_name)).size ===
      plan.filters.length,
    { message: "Selected filter names must be unique." },
  ),
);
export type ObsFilterPlan = typeof ObsFilterPlanSchema.Type;
export function automationObsFilterSchemas(draft: boolean) {
  const name = draft ? Schema.String.check(Schema.isMaxLength(200)) : text(200);
  const target = Schema.Union([
    Schema.Struct({ type: Schema.Literal("scene"), scene: name }),
    Schema.Struct({ type: Schema.Literal("source"), scene: name, name }),
  ]);
  return defineCatalog({
    "filter-state": Schema.Struct({
      type: Schema.Literal("filter-state"),
      target,
      filter: name,
      state: Schema.Literals(["enabled", "disabled", "toggle"]),
    }),
    "hide-filters": Schema.Struct({
      type: Schema.Literal("hide-filters"),
      target,
    }),
    "random-filter-state": Schema.Struct({
      type: Schema.Literal("random-filter-state"),
      target,
      state: Schema.Literals(["enabled", "disabled", "toggle"]),
    }),
  });
}
export type AutomationObsFilter = Schema.Schema.Type<
  ReturnType<typeof automationObsFilterSchema>
>;
/** Selection may remain nonempty when every selected filter already matches. */
export function obsFilterPlanResult(plan: ObsFilterPlan) {
  const writes = plan.filters.filter(
    (item) => item.observed_enabled !== item.desired_enabled,
  ).length;
  return {
    ...visibilityResult(writes),
    source_uuid: plan.source_uuid,
    ...(plan.mode !== "all"
      ? {
          selected_filter_name: plan.filters[0]?.filter_name ?? null,
          filter_enabled: plan.filters[0]?.desired_enabled ?? null,
        }
      : {}),
  };
}
export function obsFilterResultCapacity(single: boolean) {
  return {
    ...visibilityResult(256),
    changed: false,
    source_uuid: "\u0000".repeat(200),
    ...(single
      ? { selected_filter_name: "\u0000".repeat(2000), filter_enabled: false }
      : {}),
  };
}
/** Explicit simulated result: preview has not selected or inspected a real OBS filter. */
export function obsFilterPreview(single: boolean) {
  return {
    ...visibilityResult(0),
    source_uuid: null,
    ...(single ? { selected_filter_name: null, filter_enabled: null } : {}),
  };
}

export const automationObsFilterSchema = (draft: boolean) =>
  catalogSchema(automationObsFilterSchemas(draft));
