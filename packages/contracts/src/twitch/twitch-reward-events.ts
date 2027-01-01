import * as Schema from "effect/Schema";
const text = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const id = text(512).check(Schema.isMinLength(1));
const count = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
/** Optional lookup-time facts, never inferred from the redemption payload. */
export const TwitchRewardRedemptionFactsSchema = Schema.Struct({
  backgroundColor: Schema.String.check(Schema.isPattern(/^#[0-9a-fA-F]{6}$/)),
  globalCooldown: count,
  maxPerStream: count,
  maxPerUserPerStream: count,
  requiresUserInput: Schema.Boolean,
  skipsQueue: Schema.Boolean,
});
export type TwitchRewardRedemptionFacts =
  typeof TwitchRewardRedemptionFactsSchema.Type;
export const twitchCustomRewardTypes = [
  "channel.channel_points_custom_reward_redemption.add",
  "channel.channel_points_custom_reward_redemption.update",
] as const;
export const TwitchCustomRewardStatusSchema = Schema.Literals([
  "unknown",
  "unfulfilled",
  "fulfilled",
  "canceled",
]);
export const TwitchCustomRewardEventWireSchema = Schema.Struct({
  id,
  broadcaster_user_id: id,
  broadcaster_user_login: text(100).check(Schema.isMinLength(1)),
  broadcaster_user_name: text(200).check(Schema.isMinLength(1)),
  user_id: id,
  user_login: text(100).check(Schema.isMinLength(1)),
  user_name: text(120).check(Schema.isMinLength(1)),
  user_input: text(2000),
  status: TwitchCustomRewardStatusSchema,
  redeemed_at: text(100).check(Schema.isMinLength(1)),
  reward: Schema.Struct({
    id,
    title: text(45).check(Schema.isMinLength(1)),
    prompt: text(200),
    cost: Schema.Number.check(
      Schema.isInt(),
      Schema.isBetween({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
    ),
  }),
});
export const TwitchAutomaticRewardKindSchema = Schema.Literals([
  "single_message_bypass_sub_mode",
  "send_highlighted_message",
  "random_sub_emote_unlock",
  "chosen_sub_emote_unlock",
  "chosen_modified_sub_emote_unlock",
]);
export const twitchRewardTriggerFilterSchema = (draft: boolean) =>
  Schema.Union([
    Schema.Struct({
      event: Schema.Literal("automatic"),
      rewardType: Schema.optional(TwitchAutomaticRewardKindSchema),
      rewardId: Schema.optional(Schema.Never),
      status: Schema.optional(Schema.Never),
    }),
    Schema.Struct({
      event: Schema.Literal("add"),
      rewardId: Schema.optional(draft ? text(512) : id),
      status: Schema.optional(Schema.Never),
    }),
    Schema.Struct({
      event: Schema.Literal("update"),
      rewardId: Schema.optional(draft ? text(512) : id),
      status: Schema.optional(Schema.Literals(["fulfilled", "canceled"])),
    }),
  ]);
export const TwitchRewardTriggerFilterSchema =
  twitchRewardTriggerFilterSchema(false);
export type TwitchRewardTriggerFilter =
  typeof TwitchRewardTriggerFilterSchema.Type;
export function matchesTwitchRewardTrigger(
  filter: TwitchRewardTriggerFilter,
  fields: Record<string, unknown>,
): boolean {
  if (filter.event === "automatic")
    return (
      fields.providerType ===
        "channel.channel_points_automatic_reward_redemption.add" &&
      (filter.rewardType === undefined ||
        fields.rewardType === filter.rewardType)
    );
  return (
    fields.providerType ===
      twitchCustomRewardTypes[filter.event === "add" ? 0 : 1] &&
    (filter.rewardId === undefined ||
      (filter.rewardId.length > 0 && fields.rewardId === filter.rewardId)) &&
    (filter.event === "add" ||
      (filter.status
        ? fields.status === filter.status
        : fields.status === "fulfilled" || fields.status === "canceled"))
  );
}
export function twitchCustomRewardExample(
  event: "add" | "update" = "add",
  status = event === "add" ? "unfulfilled" : "fulfilled",
) {
  return {
    userId: "456",
    user_id: "456",
    channel_id: "123",
    resource_id: "redemption-example",
    redemption_id: "redemption-example",
    name: "Alex",
    message: "",
    level: "Hydrate",
    quantity: 500,
    unit: "points",
    reward_id: "reward-example",
    status,
    providerType: twitchCustomRewardTypes[event === "add" ? 0 : 1],
    rawInput: "",
    rawInputUrlEncoded: "",
    rawInputEscaped: "",
    input_encoding_status: "available",
    redemptionId: "redemption-example",
    rewardId: "reward-example",
    rewardName: "Hydrate",
    rewardPrompt: "Time for a water break",
    rewardCost: 500,
    redeemed_at: "2026-10-23T12:00:00Z",
    ...(event === "update"
      ? { rewardStatus: status }
      : { counter: 1, userCounter: 1 }),
  };
}
export const twitchCustomRewardFieldLabels: Record<string, string> = {
  rawInputUrlEncoded: "URL-encoded redemption input (native encoding policy)",
  rawInputEscaped: "Regex-escaped redemption input (native literal policy)",
  input_encoding_status: "Complete encoded/escaped input availability (native)",
  settings_status: "Reward settings availability (native)",
  settingsObservedAt: "Reward settings observed at (Unix milliseconds)",
  backgroundColor: "Current reward background color",
  globalCooldown: "Current enabled global cooldown (seconds)",
  maxPerStream: "Current enabled redemptions per stream",
  maxPerUserPerStream: "Current enabled redemptions per viewer per stream",
  requiresUserInput: "Current reward requires input",
  skipsQueue: "Current Twitch redemption request queue bypass",
  counter: "Local reward redemption total",
  userCounter: "Local viewer redemption total",
  rawInput: "Raw redemption input",
  redemptionId: "Redemption ID",
  rewardId: "Reward ID",
  rewardName: "Reward title",
  rewardPrompt: "Reward prompt",
  rewardCost: "Reward cost",
  rewardStatus: "Updated redemption status",
  redeemed_at: "Redeemed at (RFC3339)",
  providerType: "Provider notification type",
};

export const twitchRewardDefinitionTypes = [
  "channel.channel_points_custom_reward.add",
  "channel.channel_points_custom_reward.update",
  "channel.channel_points_custom_reward.remove",
] as const;
export type TwitchRewardDefinitionType =
  (typeof twitchRewardDefinitionTypes)[number];
export function isTwitchRewardDefinition(
  type: string,
): type is TwitchRewardDefinitionType {
  return twitchRewardDefinitionTypes.some((value) => value === type);
}
const definitionIdentity = {
  broadcaster_user_id: id,
  broadcaster_user_login: text(100).check(Schema.isMinLength(1)),
  broadcaster_user_name: text(200).check(Schema.isMinLength(1)),
};
const rewardLimit = Schema.Struct({ is_enabled: Schema.Boolean, value: count });
const rewardImage = Schema.Struct({
  url_1x: text(2000),
  url_2x: text(2000),
  url_4x: text(2000),
});
export const TwitchRewardDefinitionWireSchema = Schema.Struct({
  ...definitionIdentity,
  id,
  title: TwitchCustomRewardEventWireSchema.fields.reward.fields.title,
  prompt: TwitchCustomRewardEventWireSchema.fields.reward.fields.prompt,
  cost: TwitchCustomRewardEventWireSchema.fields.reward.fields.cost,
  is_enabled: Schema.Boolean,
  is_paused: Schema.Boolean,
  is_in_stock: Schema.Boolean,
  is_user_input_required: Schema.Boolean,
  should_redemptions_skip_request_queue: Schema.Boolean,
  background_color: TwitchRewardRedemptionFactsSchema.fields.backgroundColor,
  max_per_stream: rewardLimit,
  max_per_user_per_stream: rewardLimit,
  global_cooldown: Schema.Struct({
    is_enabled: Schema.Boolean,
    seconds: count,
  }),
  cooldown_expires_at: Schema.NullOr(text(100)),
  redemptions_redeemed_current_stream: Schema.NullOr(count),
  image: Schema.NullOr(rewardImage),
  default_image: rewardImage,
});
const definition = TwitchRewardDefinitionWireSchema.fields;
export const TwitchRewardDefinitionFieldsSchema = Schema.Struct({
  ...definitionIdentity,
  account_id: id,
  rewardId: id,
  rewardTitle: definition.title,
  rewardPrompt: definition.prompt,
  rewardCost: definition.cost,
  rewardEnabled: Schema.Boolean,
  rewardPaused: Schema.Boolean,
  rewardInStock: Schema.Boolean,
  rewardInputRequired: Schema.Boolean,
  rewardSkipRequestQueue: Schema.Boolean,
  rewardBackgroundColor: definition.background_color,
  rewardMaxPerStream: count,
  rewardMaxPerStreamEnabled: Schema.Boolean,
  rewardMaxPerUserPerStream: count,
  rewardMaxPerUserPerStreamEnabled: Schema.Boolean,
  rewardGlobalCooldown: count,
  rewardCooldownEnabled: Schema.Boolean,
  rewardCooldownExpiresAt: definition.cooldown_expires_at,
  rewardRedemptionsThisStream: definition.redemptions_redeemed_current_stream,
  rewardImage: definition.image,
  rewardDefaultImage: definition.default_image,
});
export const twitchRewardDefinitionExample = {
  account_id: "123",
  broadcaster_user_id: "123",
  broadcaster_user_login: "owner",
  broadcaster_user_name: "Owner",
  rewardId: "hydrate",
  rewardTitle: "Hydrate",
  rewardPrompt: "Time to drink water",
  rewardCost: 500,
  rewardEnabled: true,
  rewardPaused: false,
  rewardInStock: true,
  rewardInputRequired: false,
  rewardSkipRequestQueue: false,
  rewardBackgroundColor: "#3366FF",
  rewardMaxPerStream: 10,
  rewardMaxPerStreamEnabled: true,
  rewardMaxPerUserPerStream: 0,
  rewardMaxPerUserPerStreamEnabled: false,
  rewardGlobalCooldown: 60,
  rewardCooldownEnabled: true,
  rewardCooldownExpiresAt: null,
  rewardRedemptionsThisStream: null,
  rewardImage: null,
  rewardDefaultImage: {
    url_1x: "https://example.com/1.png",
    url_2x: "https://example.com/2.png",
    url_4x: "https://example.com/4.png",
  },
} satisfies typeof TwitchRewardDefinitionFieldsSchema.Type;
