import { twitchCustomPowerUpReadScopes } from "../twitch/twitch-automatic-powerup-events";
import type { AlertEvent } from "./alerts";
import type { SourceKind } from "../integrations/metrics";
export type AlertProviderEvent = {
  platform: SourceKind;
  type: string;
  event: AlertEvent;
  version: string;
  scope?: string;
  scopeAlternatives?: readonly string[];
};
/** Registration and editor availability use the same provider identities and permissions. */
export const alertProviderEvents: AlertProviderEvent[] = [
  ...(
    [
      ["channel.follow", "follow", "2", "moderator:read:followers"],
      ["channel.subscribe", "subscription", "1", "channel:read:subscriptions"],
      [
        "channel.subscription.message",
        "resub",
        "1",
        "channel:read:subscriptions",
      ],
      ["channel.subscription.gift", "gift", "1", "channel:read:subscriptions"],
      ["channel.cheer", "cheer", "1", "bits:read"],
      ["channel.raid", "raid", "1", ""],
      [
        "channel.channel_points_custom_reward_redemption.add",
        "reward",
        "1",
        "channel:read:redemptions",
      ],
      [
        "channel.channel_points_custom_reward_redemption.update",
        "reward",
        "1",
        "channel:read:redemptions",
      ],
      [
        "channel.channel_points_automatic_reward_redemption.add",
        "reward",
        "2",
        "channel:read:redemptions",
      ],
      ["channel.bits.use", "power_up", "1", "bits:read"],
      ["channel.custom_power_up_redemption.add", "power_up", "1", "bits:read"],
      [
        "channel.hype_train.begin",
        "hype_train_begin",
        "2",
        "channel:read:hype_train",
      ],
      [
        "channel.hype_train.progress",
        "hype_train_progress",
        "2",
        "channel:read:hype_train",
      ],
      [
        "channel.hype_train.end",
        "hype_train_end",
        "2",
        "channel:read:hype_train",
      ],
      ["channel.poll.begin", "poll_begin", "1", "channel:read:polls"],
      ["channel.poll.progress", "poll_progress", "1", "channel:read:polls"],
      ["channel.poll.end", "poll_end", "1", "channel:read:polls"],
      [
        "channel.prediction.begin",
        "prediction_begin",
        "1",
        "channel:read:predictions",
      ],
      [
        "channel.prediction.progress",
        "prediction_progress",
        "1",
        "channel:read:predictions",
      ],
      [
        "channel.prediction.lock",
        "prediction_lock",
        "1",
        "channel:read:predictions",
      ],
      [
        "channel.prediction.end",
        "prediction_end",
        "1",
        "channel:read:predictions",
      ],
      [
        "channel.charity_campaign.donate",
        "charity",
        "1",
        "channel:read:charity",
      ],
      ["channel.shoutout.receive", "shoutout", "1", "moderator:read:shoutouts"],
      ["stream.online", "stream_online", "1", ""],
      ["stream.offline", "stream_offline", "1", ""],
      ["channel.update", "channel_update", "2", ""],
    ] as const
  ).map(([type, event, version, scope]) => ({
    platform: "twitch" as const,
    type,
    event,
    version,
    scope: scope || undefined,
    ...(type === "channel.custom_power_up_redemption.add"
      ? { scopeAlternatives: twitchCustomPowerUpReadScopes }
      : type.startsWith("channel.poll.")
        ? { scopeAlternatives: ["channel:read:polls", "channel:manage:polls"] }
        : type.startsWith("channel.prediction.")
          ? {
              scopeAlternatives: [
                "channel:read:predictions",
                "channel:manage:predictions",
              ],
            }
          : type === "channel.channel_points_custom_reward_redemption.add" ||
              type ===
                "channel.channel_points_custom_reward_redemption.update" ||
              type === "channel.channel_points_automatic_reward_redemption.add"
            ? {
                scopeAlternatives: [
                  "channel:read:redemptions",
                  "channel:manage:redemptions",
                ],
              }
            : type === "channel.shoutout.receive"
              ? {
                  scopeAlternatives: [
                    "moderator:read:shoutouts",
                    "moderator:manage:shoutouts",
                  ],
                }
              : {}),
  })),
  ...(
    [
      ["newSponsorEvent", "subscription"],
      ["memberMilestoneChatEvent", "resub"],
      ["membershipGiftingEvent", "gift"],
      ["giftMembershipReceivedEvent", "gift_received"],
      ["superChatEvent", "super_chat"],
      ["superStickerEvent", "super_sticker"],
      ["giftEvent", "jewels"],
      ["pollEvent", "poll_begin"],
    ] as const
  ).map(([type, event]) => ({
    platform: "youtube" as const,
    type,
    event,
    version: "1",
  })),
  ...(
    [
      ["channel.followed", "follow"],
      ["channel.subscription.new", "subscription"],
      ["channel.subscription.renewal", "resub"],
      ["channel.subscription.gifts", "gift"],
      ["kicks.gifted", "kicks"],
      ["channel.reward.redemption.updated", "reward"],
      ["livestream.status.updated", "stream_online"],
      ["livestream.metadata.updated", "channel_update"],
    ] as const
  ).map(([type, event]) => ({
    platform: "kick" as const,
    type,
    event,
    version: "1",
    scope: "events:subscribe",
  })),
];

export function alertProviderEventAuthorized(
  event: AlertProviderEvent,
  scopes: readonly string[],
): boolean {
  return event.scopeAlternatives
    ? event.scopeAlternatives.some((scope) => scopes.includes(scope))
    : !event.scope || scopes.includes(event.scope);
}
