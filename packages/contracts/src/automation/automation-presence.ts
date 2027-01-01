import * as Schema from "effect/Schema";
export const presencePageLimit = 10;
export const presencePageFields = {
  page_index: Schema.optional(
    Schema.Number.check(
      Schema.isInt(),
      Schema.isBetween({ minimum: 0, maximum: presencePageLimit - 1 }),
    ),
  ),
  page_count: Schema.optional(
    Schema.Number.check(
      Schema.isInt(),
      Schema.isBetween({ minimum: 1, maximum: presencePageLimit }),
    ),
  ),
  total_users: Schema.optional(
    Schema.Number.check(
      Schema.isInt(),
      Schema.isBetween({ minimum: 0, maximum: 1000 }),
    ),
  ),
};
export const presencePageLabels = {
  page_index: "Page index (from zero)",
  page_count: "Pages in this observation",
  total_users: "Participants across all pages",
};
