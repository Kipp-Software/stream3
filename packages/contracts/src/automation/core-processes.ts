import * as Schema from "effect/Schema";
export const CoreProcessWatchSchema = Schema.Struct({
  id: Schema.String.check(Schema.isMaxLength(100)),
  enabled: Schema.Boolean,
  includeRunning: Schema.optional(Schema.Boolean),
  name: Schema.String.check(Schema.isMaxLength(200)),
  intervalSeconds: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 1, maximum: 3600 }),
  ),
});
export type CoreProcessWatch = typeof CoreProcessWatchSchema.Type;
