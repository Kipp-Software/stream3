import * as Schema from "effect/Schema";
const id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100));
export const CommunityExtensionSchema = Schema.Struct({
  id,
  name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(120)),
  actionId: id,
  intervalMs: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 1000, maximum: 86400000 }),
  ),
});
export const CommunityExtensionsSchema = Schema.Array(
  CommunityExtensionSchema,
).check(
  Schema.isMaxLength(16),
  Schema.makeFilter(
    (items) =>
      new Set(items.map((item) => item.id)).size === items.length ||
      "Extension IDs must be unique",
  ),
);
const fields = {
  appId: id,
  definition: CommunityExtensionSchema,
  revision: Schema.Number.check(
    Schema.isInt(),
    Schema.isGreaterThanOrEqualTo(1),
  ),
  dueAt: Schema.Number,
};
export const CommunityExtensionStateSchema = Schema.Union([
  Schema.Struct({
    ...fields,
    status: Schema.Literal("disabled"),
    runId: Schema.Null,
  }),
  Schema.Struct({
    ...fields,
    status: Schema.Literal("running"),
    runId: Schema.NullOr(id),
  }),
  Schema.Struct({ ...fields, status: Schema.Literal("stopping"), runId: id }),
  Schema.Struct({
    ...fields,
    status: Schema.Literal("failed"),
    runId: Schema.NullOr(id),
    error: Schema.String.check(Schema.isMaxLength(1000)),
  }),
]);
export type CommunityExtension = typeof CommunityExtensionSchema.Type;
export type CommunityExtensionState = typeof CommunityExtensionStateSchema.Type;
