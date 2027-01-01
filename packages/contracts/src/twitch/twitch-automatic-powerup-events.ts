import * as Schema from "effect/Schema";
import {
  TwitchCustomRewardStatusSchema,
  TwitchAutomaticRewardKindSchema,
} from "./twitch-reward-events";
const text = (maximum: number) =>
  Schema.String.check(Schema.isMaxLength(maximum));
const id = text(512).check(Schema.isMinLength(1));
const count = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
const identity = {
  id,
  broadcaster_user_id: id,
  broadcaster_user_login: text(100).check(Schema.isMinLength(1)),
  broadcaster_user_name: text(200).check(Schema.isMinLength(1)),
  user_id: id,
  user_login: text(100).check(Schema.isMinLength(1)),
  user_name: text(120).check(Schema.isMinLength(1)),
  redeemed_at: text(100).check(Schema.isMinLength(1)),
};
export const twitchAutomaticRewardTypes = [
  "channel.channel_points_automatic_reward_redemption.add",
] as const;
export const twitchCustomPowerUpManageScope = "channel:manage:power_ups";
/** Helix discovery and dedicated EventSub redemptions accept either scope. */
export const twitchCustomPowerUpReadScopes = [
  "bits:read",
  twitchCustomPowerUpManageScope,
] as const;
export const twitchCustomPowerUpTypes = [
  "channel.custom_power_up_redemption.add",
] as const;

export const TwitchAutomaticRewardEventWireSchema = Schema.Struct({
  ...identity,
  reward: Schema.Struct({
    type: TwitchAutomaticRewardKindSchema,
    channel_points: count,
    emote: Schema.optional(
      Schema.NullOr(
        Schema.Struct({ id, name: text(200).check(Schema.isMinLength(1)) }),
      ),
    ),
  }),
  message: Schema.optional(Schema.Struct({ text: text(2000) })),
});
export const TwitchCustomPowerUpEventWireSchema = Schema.Struct({
  ...identity,
  status: TwitchCustomRewardStatusSchema,
  user_input: text(2000),
  custom_power_up: Schema.Struct({
    id,
    title: text(2000).check(Schema.isMinLength(1)),
    prompt: text(2000),
    bits: count,
  }),
});
export const twitchAutomaticRewardExample = {
  userId: "456",
  user_id: "456",
  name: "Alex",
  channel_id: "123",
  resource_id: "automatic-example",
  redemption_id: "automatic-example",
  message: "An excellent stream!",
  level: "send_highlighted_message",
  quantity: 100,
  unit: "points",
  providerType: twitchAutomaticRewardTypes[0],
  rewardType: "send_highlighted_message",
  rewardCost: 100,
  userInput: "An excellent stream!",
  redemptionId: "automatic-example",
  redeemed_at: "2026-10-23T12:00:00Z",
};
export const twitchCustomPowerUpExample = {
  userId: "456",
  user_id: "456",
  name: "Alex",
  channel_id: "123",
  resource_id: "power-up-example",
  redemption_id: "power-up-example",
  message: "Great play!",
  level: "Celebration",
  quantity: 100,
  unit: "bits",
  status: "fulfilled",
  providerType: twitchCustomPowerUpTypes[0],
  rewardId: "power-up-1",
  reward_id: "power-up-1",
  counter: 12,
  userCounter: 3,
  powerUpPrompt: "Celebrate a great play",
  redemptionId: "power-up-example",
  redeemed_at: "2026-10-23T12:00:00Z",
};
export function twitchAutomaticRewardTriggerExample(
  rewardType: typeof TwitchAutomaticRewardKindSchema.Type = "send_highlighted_message",
) {
  const { message, userInput, ...common } = twitchAutomaticRewardExample;
  return {
    ...common,
    rewardType,
    level: rewardType,
    ...(rewardType === "send_highlighted_message"
      ? { message, userInput }
      : {}),
  };
}
