import { isProviderTimestamp } from "./provider-time.ts";
import * as Schema from "effect/Schema";
import {
  KickRewardRedemptionWireSchema,
  assertAutomationRuntimeText,
  escapeAutomationRegex,
  normalizeKickLogin,
} from "@stream3/contracts";

export class KickRewardPayloadError extends Error {
  constructor() {
    super(
      "Kick reward update has invalid or unsupported public identity, fields, timestamp or encoded input.",
    );
    this.name = "KickRewardPayloadError";
  }
}
/** Public reward identity is validated once at native intake; unrelated provider fields are dropped. */
export function projectKickReward(value: unknown) {
  try {
    const row = Schema.decodeUnknownSync(KickRewardRedemptionWireSchema)(value);
    if (!isProviderTimestamp(row.redeemed_at))
      throw new KickRewardPayloadError();
    const login =
      row.redeemer.channel_slug === undefined
        ? undefined
        : normalizeKickLogin(row.redeemer.channel_slug);
    if (row.redeemer.channel_slug !== undefined && !login)
      throw new KickRewardPayloadError();
    const encoded = assertAutomationRuntimeText(
      encodeURIComponent(row.user_input),
    );
    const broadcasterId = String(row.broadcaster.user_id);
    return {
      channelId: broadcasterId,
      actor: {
        provider: "kick" as const,
        userId: String(row.redeemer.user_id),
      },
      name: row.redeemer.username,
      anonymous: false,
      type: "reward" as const,
      status: row.status,
      level: row.reward.title,
      rewardId: row.reward.id.toUpperCase(),
      quantity: row.reward.cost,
      unit: "points",
      message: row.user_input,
      resourceId: row.id.toUpperCase(),
      fields: {
        redeemed_at: row.redeemed_at,
        reward_description: row.reward.description,
        account_id: broadcasterId,
        broadcaster_user_id: broadcasterId,
        broadcaster_username: row.broadcaster.username,
        broadcastUser: row.broadcaster.username,
        broadcastUsername: row.broadcaster.username,
        broadcastUserId: broadcasterId,
        ...(row.broadcaster.profile_picture === undefined
          ? {}
          : { broadcastUserProfileImage: row.broadcaster.profile_picture }),
        user: row.redeemer.username,
        ...(login ? { userName: login } : {}),
        userType: "kick" as const,
        user_name_status: login
          ? ("available" as const)
          : ("unavailable" as const),
        user_attributes_status: "unavailable" as const,
        reward_configuration_status: "unavailable" as const,
        raw_input_escaped_status: "available" as const,
        rawInputEscaped: escapeAutomationRegex(row.user_input),
        rawInput: row.user_input,
        rawInputUrlEncoded: encoded,
        "reward.id": row.reward.id.toUpperCase(),
        "reward.title": row.reward.title,
        "reward.description": row.reward.description,
        "reward.cost": row.reward.cost,
      },
    };
  } catch {
    throw new KickRewardPayloadError();
  }
}
