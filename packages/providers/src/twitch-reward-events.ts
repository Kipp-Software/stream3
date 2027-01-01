import * as Schema from "effect/Schema";
import {
  TwitchRewardDefinitionWireSchema,
  type TwitchRewardDefinitionType,
  TwitchCustomRewardEventWireSchema,
  twitchCustomRewardTypes,
  type Activity,
  encodeAutomationText,
  escapeAutomationRegex,
  isAutomationRuntimeText,
} from "@stream3/contracts";
import { isProviderTimestamp } from "./provider-time.ts";
export { twitchCustomRewardTypes } from "@stream3/contracts";
export type TwitchCustomRewardType = (typeof twitchCustomRewardTypes)[number];
export const isTwitchCustomRewardType = (
  value: string,
): value is TwitchCustomRewardType =>
  twitchCustomRewardTypes.some((type) => type === value);
export function projectTwitchCustomReward(
  type: TwitchCustomRewardType,
  payload: unknown,
  observedAt: number,
): Partial<Activity> {
  const wire = Schema.decodeUnknownSync(TwitchCustomRewardEventWireSchema)(
    payload,
  );
  if (
    !isProviderTimestamp(wire.redeemed_at) ||
    !Number.isSafeInteger(observedAt)
  )
    throw Error("Invalid reward redemption timestamp.");
  const encoded = encodeAutomationText(wire.user_input);
  const escaped = escapeAutomationRegex(wire.user_input);
  const inputEncoding: Record<string, string> =
    isAutomationRuntimeText(encoded) && isAutomationRuntimeText(escaped)
      ? {
          input_encoding_status: "available",
          rawInputUrlEncoded: encoded,
          rawInputEscaped: escaped,
        }
      : { input_encoding_status: "overflow" };
  return {
    type: "reward",
    actor: { provider: "twitch", userId: wire.user_id },
    name: wire.user_name,
    anonymous: false,
    level: wire.reward.title,
    rewardId: wire.reward.id,
    status: wire.status,
    quantity: wire.reward.cost,
    unit: "points",
    message: wire.user_input,
    fields: {
      user: wire.user_name,
      userName: wire.user_login,
      userType: "twitch",
      broadcastUserId: wire.broadcaster_user_id,
      broadcastUser: wire.broadcaster_user_name,
      broadcastUserName: wire.broadcaster_user_login,
      rawInput: wire.user_input,
      ...inputEncoding,
      redemptionId: wire.id,
      rewardId: wire.reward.id,
      rewardName: wire.reward.title,
      rewardPrompt: wire.reward.prompt,
      rewardCost: wire.reward.cost,
      redeemed_at: wire.redeemed_at,
      ...(type === "channel.channel_points_custom_reward_redemption.update"
        ? { rewardStatus: wire.status }
        : {}),
    },
  };
}

export function projectTwitchRewardDefinition(
  eventType: TwitchRewardDefinitionType,
  payload: unknown,
) {
  const wire = Schema.decodeUnknownSync(TwitchRewardDefinitionWireSchema)(
    payload,
  );
  if (
    wire.cooldown_expires_at !== null &&
    !isProviderTimestamp(wire.cooldown_expires_at)
  )
    throw Error("Invalid reward cooldown timestamp.");
  return {
    eventType,
    userId: "",
    fields: {
      broadcaster_user_id: wire.broadcaster_user_id,
      broadcaster_user_login: wire.broadcaster_user_login,
      broadcaster_user_name: wire.broadcaster_user_name,
      rewardId: wire.id,
      rewardTitle: wire.title,
      rewardPrompt: wire.prompt,
      rewardCost: wire.cost,
      rewardEnabled: wire.is_enabled,
      rewardPaused: wire.is_paused,
      rewardInStock: wire.is_in_stock,
      rewardInputRequired: wire.is_user_input_required,
      rewardSkipRequestQueue: wire.should_redemptions_skip_request_queue,
      rewardBackgroundColor: wire.background_color,
      rewardMaxPerStream: wire.max_per_stream.value,
      rewardMaxPerStreamEnabled: wire.max_per_stream.is_enabled,
      rewardMaxPerUserPerStream: wire.max_per_user_per_stream.value,
      rewardMaxPerUserPerStreamEnabled: wire.max_per_user_per_stream.is_enabled,
      rewardGlobalCooldown: wire.global_cooldown.seconds,
      rewardCooldownEnabled: wire.global_cooldown.is_enabled,
      rewardCooldownExpiresAt: wire.cooldown_expires_at,
      rewardRedemptionsThisStream: wire.redemptions_redeemed_current_stream,
      rewardImage: wire.image,
      rewardDefaultImage: wire.default_image,
    },
  };
}
