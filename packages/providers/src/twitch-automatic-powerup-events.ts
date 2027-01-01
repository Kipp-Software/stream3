import * as Schema from "effect/Schema";
import {
  TwitchAutomaticRewardEventWireSchema,
  TwitchCustomPowerUpEventWireSchema,
  twitchAutomaticRewardTypes,
  twitchCustomPowerUpTypes,
  type Activity,
} from "@stream3/contracts";
import { isProviderTimestamp } from "./provider-time.ts";
export {
  twitchAutomaticRewardTypes,
  twitchCustomPowerUpTypes,
} from "@stream3/contracts";
export const isTwitchAutomaticRewardType = (
  value: string,
): value is (typeof twitchAutomaticRewardTypes)[number] =>
  twitchAutomaticRewardTypes.some((type) => type === value);
export const isTwitchCustomPowerUpType = (
  value: string,
): value is (typeof twitchCustomPowerUpTypes)[number] =>
  twitchCustomPowerUpTypes.some((type) => type === value);
function timestamp(value: string, observedAt: number) {
  if (!isProviderTimestamp(value) || !Number.isSafeInteger(observedAt))
    throw Error("Invalid redemption timestamp.");
}
export function projectTwitchAutomaticReward(
  payload: unknown,
  observedAt: number,
): Partial<Activity> {
  const wire = Schema.decodeUnknownSync(TwitchAutomaticRewardEventWireSchema)(
    payload,
  );
  timestamp(wire.redeemed_at, observedAt);
  return {
    type: "reward",
    actor: { provider: "twitch", userId: wire.user_id },
    name: wire.user_name,
    anonymous: false,
    level: wire.reward.type,
    quantity: wire.reward.channel_points,
    unit: "points",
    ...(wire.message ? { message: wire.message.text } : {}),
    fields: {
      redemptionId: wire.id,
      redeemed_at: wire.redeemed_at,
      rewardType: wire.reward.type,
      rewardCost: wire.reward.channel_points,
      ...(wire.message ? { userInput: wire.message.text } : {}),
      ...(wire.reward.emote
        ? {
            unlockedEmoteId: wire.reward.emote.id,
            unlockedEmoteName: wire.reward.emote.name,
          }
        : {}),
    },
  };
}
export function projectTwitchCustomPowerUp(
  payload: unknown,
  observedAt: number,
): Partial<Activity> {
  const wire = Schema.decodeUnknownSync(TwitchCustomPowerUpEventWireSchema)(
    payload,
  );
  timestamp(wire.redeemed_at, observedAt);
  return {
    type: "power_up",
    actor: { provider: "twitch", userId: wire.user_id },
    name: wire.user_name,
    anonymous: false,
    level: wire.custom_power_up.title,
    rewardId: wire.custom_power_up.id,
    quantity: wire.custom_power_up.bits,
    unit: "bits",
    status: wire.status,
    message: wire.user_input,
    fields: {
      redemptionId: wire.id,
      redeemed_at: wire.redeemed_at,
      powerUpPrompt: wire.custom_power_up.prompt,
    },
  };
}
