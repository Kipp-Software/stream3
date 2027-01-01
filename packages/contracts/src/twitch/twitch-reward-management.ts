import * as Schema from "effect/Schema";
import { TwitchRewardBaselineSettingsSchema } from "./twitch-reward-baselines";
import type { AutomationPlatformOperation } from "../automation/automation-platform";

const id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512));
const account = Schema.String.check(Schema.isPattern(/^[1-9][0-9]{0,99}$/));
const fields = TwitchRewardBaselineSettingsSchema.fields;
export const TwitchRewardCreateSettingsSchema = Schema.Struct({
  background_color: fields.background_color,
  is_user_input_required: fields.is_user_input_required,
  should_redemptions_skip_request_queue:
    fields.should_redemptions_skip_request_queue,
  is_max_per_stream_enabled: fields.is_max_per_stream_enabled,
  max_per_stream: fields.max_per_stream,
  is_max_per_user_per_stream_enabled: fields.is_max_per_user_per_stream_enabled,
  max_per_user_per_stream: fields.max_per_user_per_stream,
  is_global_cooldown_enabled: fields.is_global_cooldown_enabled,
  global_cooldown_seconds: fields.global_cooldown_seconds,
}).check(
  Schema.makeFilter(
    (value) =>
      (!value.is_max_per_stream_enabled || value.max_per_stream > 0) &&
      (!value.is_max_per_user_per_stream_enabled ||
        value.max_per_user_per_stream > 0) &&
      (!value.is_global_cooldown_enabled ||
        (value.global_cooldown_seconds > 0 &&
          value.global_cooldown_seconds <= 604800)),
  ),
);
export type TwitchRewardCreateSettings =
  typeof TwitchRewardCreateSettingsSchema.Type;
export function twitchRewardCreateSettings(
  operation: Extract<AutomationPlatformOperation, { type: "reward-create" }>,
) {
  return {
    background_color: "#9147FF",
    is_user_input_required: false,
    should_redemptions_skip_request_queue: false,
    is_max_per_stream_enabled: false,
    max_per_stream: 0,
    is_max_per_user_per_stream_enabled: false,
    max_per_user_per_stream: 0,
    is_global_cooldown_enabled: false,
    global_cooldown_seconds: 0,
    ...operation.twitchSettings,
    title: operation.title,
    prompt: operation.prompt ?? "",
    cost: operation.cost,
    is_enabled: operation.enabled,
    is_paused: false,
  };
}
const settings = TwitchRewardBaselineSettingsSchema.check(
  Schema.makeFilter(
    (value) =>
      value.local === undefined &&
      (!value.is_global_cooldown_enabled ||
        value.global_cooldown_seconds <= 604800),
  ),
);
export const TwitchRewardManagementPlanSchema = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("twitch-reward-delete"),
    account_id: account,
    reward_id: id,
  }),
  Schema.Struct({
    kind: Schema.Literal("twitch-reward-create"),
    account_id: account,
    settings,
  }),
  Schema.Struct({
    kind: Schema.Literal("twitch-reward-duplicate"),
    account_id: account,
    reward_id: id,
    title: fields.title,
    settings,
  }),
]);
export type TwitchRewardManagementPlan =
  typeof TwitchRewardManagementPlanSchema.Type;
export const TwitchRewardManagementResultSchema = Schema.Struct({
  acknowledged: Schema.Literal(true),
  details_available: Schema.optional(Schema.Boolean),
  reward_id: Schema.optional(id),
  title: Schema.optional(fields.title),
  cost: Schema.optional(fields.cost),
  enabled: Schema.optional(Schema.Boolean),
});
