import * as Schema from "effect/Schema";
const minute = Schema.Literals([1, 2, 3, 4, 5]);
const detail = Schema.String.check(Schema.isMaxLength(2000));
const common = {
  pending: Schema.Boolean,
  lastMissed: Schema.NullOr(
    Schema.Struct({
      at: Schema.Number.check(
        Schema.isInt(),
        Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
      ),
      minutes: minute,
      reason: detail,
    }),
  ),
};
export const TwitchUpcomingAdsStatusSchema = Schema.Union([
  Schema.Struct({
    ...common,
    status: Schema.Literal("idle"),
    reason: Schema.Literals([
      "no-demand",
      "disconnected",
      "missing-scope",
      "offline",
    ]),
  }),
  Schema.Struct({
    ...common,
    status: Schema.Literal("monitoring"),
    nextAdAt: Schema.NullOr(Schema.String.check(Schema.isMaxLength(64))),
    nextMinute: Schema.NullOr(minute),
  }),
  Schema.Struct({
    ...common,
    status: Schema.Literal("unavailable"),
    message: detail,
  }),
]);
export type TwitchUpcomingAdsStatus = Schema.Schema.Type<
  typeof TwitchUpcomingAdsStatusSchema
>;
