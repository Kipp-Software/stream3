import { twitchChatMessageEvent } from "./twitch-chat-message-events";
import { twitchBotWhisperEvent } from "./twitch-bot-whisper-events";
import { twitchBotEventNames } from "./twitch-bot-events";
import { twitchWhisperEvent } from "./twitch-whisper-events";
import { twitchEmoteEventNames } from "./twitch-emote-events";
import { twitchConnectionEventNames } from "./twitch-connection-events";
import { twitchSharedModerationEventNames } from "./twitch-shared-moderation";
import {
  twitchGuestStarTypes,
  twitchGuestStarScopes,
  twitchGuestStarLabels,
} from "./twitch-guest-star-events";
import { twitchChatModeEventNames } from "./twitch-chat-mode-events";
import { twitchChannelCoordinationEventNames } from "./twitch-channel-coordination";
import { twitchNotificationEventNames } from "./twitch-notification-events";
import { twitchCharityTypes } from "./twitch-charity-events";
import { twitchRewardDefinitionTypes } from "./twitch-reward-events";
import { twitchGoalTypes } from "./twitch-goal-events";
/** Operational subscriptions are independent of public alert categories. */
export const twitchOperationalDescriptors = [
  {
    type: twitchWhisperEvent,
    version: "1",
    condition: "user",
    authorization: [["user:read:whispers", "user:manage:whispers"]],
  },
  ...twitchGuestStarTypes.map(
    (type) =>
      ({
        type,
        version: "beta",
        condition: "broadcaster-and-moderator",
        authorization: [twitchGuestStarScopes],
      }) as const,
  ),
  ...twitchCharityTypes.map(
    (type) =>
      ({
        type,
        version: "1",
        condition: "broadcaster",
        authorization: [["channel:read:charity"]],
      }) as const,
  ),
  ...twitchRewardDefinitionTypes.map(
    (type) =>
      ({
        type,
        version: "1",
        condition: "broadcaster",
        authorization: [
          ["channel:read:redemptions", "channel:manage:redemptions"],
        ],
      }) as const,
  ),
  ...twitchGoalTypes.map(
    (type) =>
      ({
        type,
        version: "1",
        condition: "broadcaster",
        authorization: [["channel:read:goals"]],
      }) as const,
  ),
  {
    type: "channel.suspicious_user.update",
    version: "1",
    condition: "broadcaster-and-moderator",
    authorization: [["moderator:read:suspicious_users"]],
  },
  {
    type: "channel.suspicious_user.message",
    version: "1",
    condition: "broadcaster-and-moderator",
    authorization: [["moderator:read:suspicious_users"]],
  },

  {
    type: "channel.unban_request.create",
    version: "1",
    condition: "broadcaster-and-moderator",
    authorization: [
      ["moderator:read:unban_requests", "moderator:manage:unban_requests"],
    ],
  },
  {
    type: "channel.unban_request.resolve",
    version: "1",
    condition: "broadcaster-and-moderator",
    authorization: [
      ["moderator:read:unban_requests", "moderator:manage:unban_requests"],
    ],
  },
  {
    type: "channel.moderate",
    version: "2",
    condition: "broadcaster-and-moderator",
    authorization: [
      ["moderator:read:blocked_terms", "moderator:manage:blocked_terms"],
      ["moderator:read:chat_settings", "moderator:manage:chat_settings"],
      ["moderator:read:unban_requests", "moderator:manage:unban_requests"],
      ["moderator:read:banned_users", "moderator:manage:banned_users"],
      ["moderator:read:chat_messages", "moderator:manage:chat_messages"],
      ["moderator:read:warnings", "moderator:manage:warnings"],
      ["moderator:read:moderators"],
      ["moderator:read:vips"],
    ],
  },
  {
    type: "channel.ban",
    version: "1",
    authorization: [["channel:moderate"]],
    condition: "broadcaster",
  },
  {
    type: "channel.moderator.add",
    version: "1",
    authorization: [["moderation:read"]],
    condition: "broadcaster",
  },
  {
    type: "channel.moderator.remove",
    version: "1",
    authorization: [["moderation:read"]],
    condition: "broadcaster",
  },
  {
    type: "channel.vip.add",
    version: "1",
    authorization: [["channel:read:vips", "channel:manage:vips"]],
    condition: "broadcaster",
  },
  {
    type: "channel.vip.remove",
    version: "1",
    authorization: [["channel:read:vips", "channel:manage:vips"]],
    condition: "broadcaster",
  },

  {
    type: "channel.warning.send",
    version: "1",
    authorization: [["moderator:read:warnings", "moderator:manage:warnings"]],
    condition: "broadcaster-and-moderator",
  },
  {
    type: "channel.warning.acknowledge",
    version: "1",
    authorization: [["moderator:read:warnings", "moderator:manage:warnings"]],
    condition: "broadcaster-and-moderator",
  },
  {
    type: "channel.shield_mode.begin",
    version: "1",
    authorization: [
      ["moderator:read:shield_mode", "moderator:manage:shield_mode"],
    ],
    condition: "broadcaster-and-moderator",
  },
  {
    type: "channel.shield_mode.end",
    version: "1",
    authorization: [
      ["moderator:read:shield_mode", "moderator:manage:shield_mode"],
    ],
    condition: "broadcaster-and-moderator",
  },
  {
    type: "channel.shoutout.create",
    version: "1",
    authorization: [["moderator:read:shoutouts", "moderator:manage:shoutouts"]],
    condition: "broadcaster-and-moderator",
  },
  {
    type: "channel.ad_break.begin",
    version: "1",
    authorization: [["channel:read:ads"]],
    condition: "broadcaster",
  },
  {
    type: "automod.message.hold",
    version: "2",
    authorization: [["moderator:manage:automod"]],
    condition: "broadcaster-and-moderator",
  },
  {
    type: "automod.message.update",
    version: "2",
    authorization: [["moderator:manage:automod"]],
    condition: "broadcaster-and-moderator",
  },
  {
    type: "automod.terms.update",
    version: "1",
    authorization: [["moderator:manage:automod"]],
    condition: "broadcaster-and-moderator",
  },
] as const;
export type TwitchOperationalType =
  (typeof twitchOperationalDescriptors)[number]["type"];
export function isTwitchOperationalType(
  type: string,
): type is TwitchOperationalType {
  return twitchOperationalDescriptors.some((item) => item.type === type);
}

/** Native semantic events include derived observations; they are not wire subscriptions. */
export const twitchOperationalEventNames = [
  twitchChatMessageEvent,
  twitchBotWhisperEvent,
  twitchWhisperEvent,
  ...twitchBotEventNames,
  ...twitchConnectionEventNames,
  ...twitchEmoteEventNames,
  ...twitchGuestStarTypes,
  ...twitchChannelCoordinationEventNames,
  ...twitchChatModeEventNames,
  ...twitchNotificationEventNames,
  ...twitchCharityTypes,
  ...twitchRewardDefinitionTypes,
  ...twitchGoalTypes,
  "channel.suspicious_user.update",
  "channel.suspicious_user.message",
  "channel.unban_request.create",
  "channel.unban_request.resolve.approved",
  "channel.unban_request.resolve.denied",
  ...twitchSharedModerationEventNames,
  "channel.moderate.clear",
  "channel.moderate.delete",
  "channel.moderate.unban",
  "channel.moderate.untimeout",
  "channel.ban.permanent",
  "channel.ban.timeout",
  "channel.moderator.add",
  "channel.moderator.remove",
  "channel.vip.add",
  "channel.vip.remove",

  "channel.warning.send",
  "channel.warning.acknowledge",
  "channel.shield_mode.begin",
  "channel.shield_mode.end",
  "channel.shoutout.create",
  "channel.ad_break.begin",
  "automod.message.hold",
  "automod.message.update",
  "automod.terms.update.add_blocked",
  "automod.terms.update.remove_blocked",
  "automod.terms.update.add_permitted",
  "automod.terms.update.remove_permitted",
  "stream3.twitch.ad.upcoming",
] as const;
export type TwitchOperationalEvent =
  (typeof twitchOperationalEventNames)[number];
export function isTwitchOperationalEvent(
  value: string,
): value is TwitchOperationalEvent {
  return twitchOperationalEventNames.some((name) => name === value);
}
export const twitchOperationalSubscriptionLabels: Record<
  TwitchOperationalType,
  string
> = {
  [twitchWhisperEvent]: "Whispers received",
  ...twitchGuestStarLabels,
  "channel.charity_campaign.start": "Charity Campaign Started",
  "channel.charity_campaign.progress": "Charity Campaign Progress",
  "channel.charity_campaign.stop": "Charity Campaign Stopped",
  "channel.channel_points_custom_reward.add": "Reward created",
  "channel.channel_points_custom_reward.update": "Reward updated",
  "channel.channel_points_custom_reward.remove": "Reward deleted",
  "channel.goal.begin": "Goal Begin",
  "channel.goal.progress": "Goal Progress",
  "channel.goal.end": "Goal End",
  "channel.suspicious_user.update": "Suspicious User Update",
  "channel.suspicious_user.message": "Suspicious User Message",
  "channel.unban_request.create": "Unban Request Created",
  "channel.unban_request.resolve": "Unban Request Resolved",
  "channel.moderate": "Chat clearing, deletion and ban removal",
  "channel.ban": "Bans and timeouts",
  "channel.moderator.add": "Moderator Added",
  "channel.moderator.remove": "Moderator Removed",
  "channel.vip.add": "VIP Added",
  "channel.vip.remove": "VIP Removed",
  "channel.warning.send": "Warned User",
  "channel.warning.acknowledge": "Warning Acknowledged",
  "channel.shield_mode.begin": "Shield Mode Begin",
  "channel.shield_mode.end": "Shield Mode End",
  "channel.shoutout.create": "Shoutout Created",
  "channel.ad_break.begin": "Ad Break Begin",
  "automod.message.hold": "AutoMod Message Held",
  "automod.message.update": "AutoMod Message Updated",
  "automod.terms.update": "AutoMod term changes",
};

export const twitchRoleEventNames = [
  "channel.moderator.add",
  "channel.moderator.remove",
  "channel.vip.add",
  "channel.vip.remove",
] as const;
export function isTwitchRoleEvent(
  value: string,
): value is (typeof twitchRoleEventNames)[number] {
  return twitchRoleEventNames.some((name) => name === value);
}

export const twitchBanEventNames = [
  "channel.ban.permanent",
  "channel.ban.timeout",
] as const;
export function isTwitchBanEvent(
  value: string,
): value is (typeof twitchBanEventNames)[number] {
  return twitchBanEventNames.some((name) => name === value);
}

export const twitchModerateEventNames = [
  ...twitchSharedModerationEventNames,
  "channel.moderate.clear",
  "channel.moderate.delete",
  "channel.moderate.unban",
  "channel.moderate.untimeout",
] as const;
export function isTwitchModerateEvent(
  value: string,
): value is (typeof twitchModerateEventNames)[number] {
  return twitchModerateEventNames.some((name) => name === value);
}

export const twitchUnbanRequestEventNames = [
  "channel.unban_request.create",
  "channel.unban_request.resolve.approved",
  "channel.unban_request.resolve.denied",
] as const;
export function isTwitchUnbanRequestEvent(
  value: string,
): value is (typeof twitchUnbanRequestEventNames)[number] {
  return twitchUnbanRequestEventNames.some((name) => name === value);
}

export const twitchSuspiciousEventNames = [
  "channel.suspicious_user.update",
  "channel.suspicious_user.message",
] as const;
export function isTwitchSuspiciousEvent(
  value: string,
): value is (typeof twitchSuspiciousEventNames)[number] {
  return twitchSuspiciousEventNames.some((name) => name === value);
}
