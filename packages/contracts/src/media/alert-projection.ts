import * as Schema from "effect/Schema";

export const customActivityTypes = [
  "follow",
  "subscription",
  "resub",
  "gift",
  "gift_received",
  "tip",
  "raid",
  "reward",
] as const;

/** Only mapped presentation values can be promoted; identity fields have separate owners. */
export const alertProjectionFieldTypes = {
  name: "string",
  detail: "string",
  message: "string",
  unit: "string",
  level: "string",
  currency: "string",
  quantity: "number",
  amount: "number",
  months: "number",
  anonymous: "boolean",
  reward_id: "string",
  status: "string",
} as const;
export const AlertProjectionSchema = Schema.Struct({
  type: Schema.Literals(["custom", ...customActivityTypes]),
  canonicalFields: Schema.Array(
    Schema.Literals(
      Object.keys(
        alertProjectionFieldTypes,
      ) as (keyof typeof alertProjectionFieldTypes)[],
    ),
  ).check(
    Schema.isMaxLength(Object.keys(alertProjectionFieldTypes).length),
    Schema.makeFilter((fields) => new Set(fields).size === fields.length),
  ),
});
export type AlertProjection = Schema.Schema.Type<typeof AlertProjectionSchema>;
