import * as Schema from "effect/Schema";
export const StreamlabsWheelStatusSchema = Schema.Struct({
  revision: Schema.Number,
  accountId: Schema.String,
  name: Schema.String,
  connected: Schema.Boolean,
  canRetryCredentials: Schema.Boolean,
  available: Schema.Boolean,
  authorizing: Schema.Boolean,
  redirectUri: Schema.String,
  error: Schema.NullOr(Schema.String),
});
export const StreamlabsWheelBeginSchema = Schema.Struct({
  expectedRevision: Schema.Number.check(
    Schema.isInt(),
    Schema.isGreaterThanOrEqualTo(0),
  ),
  app: Schema.optional(
    Schema.Struct({
      clientId: Schema.String.check(
        Schema.isMinLength(1),
        Schema.isMaxLength(500),
      ),
      clientSecret: Schema.String.check(
        Schema.isMinLength(1),
        Schema.isMaxLength(4096),
      ),
    }),
  ),
});
export type StreamlabsWheelStatus = Schema.Schema.Type<
  typeof StreamlabsWheelStatusSchema
>;
