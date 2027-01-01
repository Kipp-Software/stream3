import * as Schema from "effect/Schema";
import { TwitchRewardPolicySchema } from "./reward-counters";
const safe = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
const positive = safe.check(Schema.isGreaterThanOrEqualTo(1));
const rewardId = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(512),
);
const identity = {
  accountId: Schema.String.check(Schema.isPattern(/^[1-9][0-9]{0,99}$/)),
  clientId: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100)),
};
export const TwitchRewardLocalSettingsSchema = Schema.Struct({
  ...TwitchRewardPolicySchema.fields,
  persistTotal: Schema.Boolean,
  persistUsers: Schema.Boolean,
  groups: Schema.Array(
    Schema.Struct({
      id: Schema.String.check(Schema.isUUID()),
      revision: positive,
    }),
  ).check(Schema.isMaxLength(1)),
});
export type TwitchRewardLocalSettings =
  typeof TwitchRewardLocalSettingsSchema.Type;
export const TwitchRewardBaselineSettingsSchema = Schema.Struct({
  title: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(45)),
  prompt: Schema.String.check(Schema.isMaxLength(200)),
  cost: positive,
  background_color: Schema.String.check(
    Schema.makeFilter((value) => /^#[0-9a-fA-F]{6}$/.test(value), {
      message: "Enter a six-digit hex color, such as #9147FF.",
    }),
  ),
  is_enabled: Schema.Boolean,
  is_user_input_required: Schema.Boolean,
  is_paused: Schema.Boolean,
  should_redemptions_skip_request_queue: Schema.Boolean,
  is_max_per_stream_enabled: Schema.Boolean,
  max_per_stream: safe,
  is_max_per_user_per_stream_enabled: Schema.Boolean,
  max_per_user_per_stream: safe,
  is_global_cooldown_enabled: Schema.Boolean,
  global_cooldown_seconds: safe,
  local: Schema.optional(TwitchRewardLocalSettingsSchema),
}).check(
  Schema.makeFilter(
    (value) =>
      ((!value.is_max_per_stream_enabled || value.max_per_stream > 0) &&
        (!value.is_max_per_user_per_stream_enabled ||
          value.max_per_user_per_stream > 0) &&
        (!value.is_global_cooldown_enabled ||
          value.global_cooldown_seconds > 0)) ||
      "Enabled reward limits must be positive.",
  ),
);
export type TwitchRewardBaselineSettings =
  typeof TwitchRewardBaselineSettingsSchema.Type;
export const TwitchRewardBaselineMetadataSchema = Schema.Struct({
  id: Schema.String.check(Schema.isUUID()),
  revision: positive,
  schemaVersion: Schema.Literal(1),
  provenance: Schema.Literal("explicit-provider-capture"),
  capturedAt: safe,
  ...identity,
  rewardId,
});
export type TwitchRewardBaselineMetadata =
  typeof TwitchRewardBaselineMetadataSchema.Type;
export const TwitchRewardBaselineSchema = Schema.Struct({
  ...TwitchRewardBaselineMetadataSchema.fields,
  settings: TwitchRewardBaselineSettingsSchema,
});
export type TwitchRewardBaseline = typeof TwitchRewardBaselineSchema.Type;
export const TwitchRewardBaselineSummarySchema = Schema.Struct({
  ...TwitchRewardBaselineMetadataSchema.fields,
  title: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(45)),
});
export type TwitchRewardBaselineSummary =
  typeof TwitchRewardBaselineSummarySchema.Type;
export const TwitchRewardBaselineListSchema = Schema.Struct({
  records: Schema.Array(TwitchRewardBaselineSummarySchema).check(
    Schema.isMaxLength(256),
  ),
  current: Schema.NullOr(Schema.Struct(identity)),
  canCapture: Schema.Boolean,
  limit: Schema.Literal(256),
});
export type TwitchRewardBaselineList =
  typeof TwitchRewardBaselineListSchema.Type;
export const TwitchRewardBaselineGetSchema = Schema.Struct({
  baselineId: Schema.String.check(Schema.isUUID()),
  revision: positive,
});
export const TwitchRewardBaselineCaptureSchema = Schema.Struct({
  rewardId,
  expectedIdentity: Schema.Struct(identity),
  expected: Schema.NullOr(TwitchRewardBaselineGetSchema),
});
export type TwitchRewardBaselineCapture =
  typeof TwitchRewardBaselineCaptureSchema.Type;
export const TwitchRewardBaselineForgetSchema = Schema.Struct({
  baselineId: Schema.String.check(Schema.isUUID()),
  expectedRevision: positive,
  confirmed: Schema.Literal(true),
});
export type TwitchRewardBaselineForget =
  typeof TwitchRewardBaselineForgetSchema.Type;
