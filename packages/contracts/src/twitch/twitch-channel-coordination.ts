import type { AutomationValue } from "../automation/automation-value";
import * as Schema from "effect/Schema";
const text = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const id = text(512).check(Schema.isMinLength(1));
const login = text(100).check(Schema.isMinLength(1));
const name = text(200).check(Schema.isMinLength(1));
const viewers = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
export const TwitchOutgoingRaidWireSchema = Schema.Struct({
  from_broadcaster_user_id: id,
  from_broadcaster_user_login: login,
  from_broadcaster_user_name: name,
  to_broadcaster_user_id: id,
  to_broadcaster_user_login: login,
  to_broadcaster_user_name: name,
  viewers,
});
export const TwitchSharedChatParticipantSchema = Schema.Struct({
  broadcaster_user_id: id,
  broadcaster_user_login: login,
  broadcaster_user_name: name,
});
const session = {
  session_id: id,
  broadcaster_user_id: id,
  broadcaster_user_login: login,
  broadcaster_user_name: name,
  host_broadcaster_user_id: id,
  host_broadcaster_user_login: login,
  host_broadcaster_user_name: name,
};
export const TwitchSharedChatBeginUpdateWireSchema = Schema.Struct({
  ...session,
  participants: Schema.Array(TwitchSharedChatParticipantSchema).check(
    Schema.isMaxLength(100),
  ),
});
export const TwitchSharedChatEndWireSchema = Schema.Struct({
  ...session,
  participants: Schema.optional(Schema.Never),
});
const moderatorId = text(100).check(Schema.isMinLength(1));
const raidModerationCommon = {
  broadcaster_user_id: moderatorId,
  broadcaster_user_login: login,
  broadcaster_user_name: name,
  moderator_user_id: moderatorId,
  moderator_user_login: login,
  moderator_user_name: name,
  source_broadcaster_user_id: moderatorId,
  source_broadcaster_user_login: login,
  source_broadcaster_user_name: Schema.NullOr(name),
};
const raidTarget = { user_id: moderatorId, user_login: login, user_name: name };
export const TwitchRaidModerationWireSchema = Schema.Union([
  Schema.Struct({
    ...raidModerationCommon,
    action: Schema.Literal("raid"),
    raid: Schema.Struct({ ...raidTarget, viewer_count: viewers }),
  }),
  Schema.Struct({
    ...raidModerationCommon,
    action: Schema.Literal("unraid"),
    unraid: Schema.Struct(raidTarget),
  }),
]);
export const twitchSharedChatTypes = [
  "channel.shared_chat.begin",
  "channel.shared_chat.update",
  "channel.shared_chat.end",
] as const;
export type TwitchSharedChatType = (typeof twitchSharedChatTypes)[number];
export const twitchChannelCoordinationEventNames = [
  "channel.raid.send",
  "channel.raid.start",
  "channel.raid.cancelled",
  ...twitchSharedChatTypes,
] as const;
export type TwitchChannelCoordinationEvent =
  (typeof twitchChannelCoordinationEventNames)[number];
export function isTwitchChannelCoordinationEvent(
  value: string,
): value is TwitchChannelCoordinationEvent {
  return twitchChannelCoordinationEventNames.some((type) => type === value);
}
export const twitchSharedChatEnrichmentScopes = [
  ["moderation:read", "channel:manage:moderators"],
  ["channel:read:vips", "channel:manage:vips"],
  ["channel:read:subscriptions"],
] as const;
export function twitchRaidProfileImageError(value: string): string | undefined {
  if (!value || value.length > 2000)
    return "Use a bounded HTTPS profile image URL.";
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code < 32 || code === 127)
      return "Use a bounded HTTPS profile image URL.";
  }
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password)
      return "Use an HTTPS profile image URL without credentials.";
  } catch {
    return "Use a valid HTTPS profile image URL.";
  }
  if (JSON.stringify(value).slice(1, -1).length > 2000)
    return "Escaped profile image URL exceeds the native field limit.";
}
export const TwitchRaidProfileImageSchema = text(2000).check(
  Schema.makeFilter(
    (value) => twitchRaidProfileImageError(value) === undefined,
    {
      message:
        "Use a bounded HTTPS profile image URL with bounded JSON-string-content escaping.",
    },
  ),
);
export const twitchChannelCoordinationLabels: Record<
  TwitchChannelCoordinationEvent,
  string
> = {
  "channel.raid.send": "Twitch · Raid Send",
  "channel.raid.start": "Twitch · Raid Start (observed command)",
  "channel.raid.cancelled": "Twitch · Raid Cancelled (observed command)",
  "channel.shared_chat.begin": "Twitch · Shared Chat Session Begin",
  "channel.shared_chat.update": "Twitch · Shared Chat Session Update",
  "channel.shared_chat.end": "Twitch · Shared Chat Session End",
};
const identity = {
  account_id: "12345",
  broadcaster_user_id: "12345",
  broadcaster_user_login: "channel",
  broadcaster_user_name: "Channel",
};
const host = {
  host_broadcaster_user_id: "45678",
  host_broadcaster_user_login: "host",
  host_broadcaster_user_name: "Host",
};
export function twitchChannelCoordinationExample(
  type: TwitchChannelCoordinationEvent,
): Record<string, AutomationValue> {
  if (type === "channel.raid.send")
    return {
      account_id: "12345",
      from_broadcaster_user_id: "12345",
      from_broadcaster_user_login: "channel",
      from_broadcaster_user_name: "Channel",
      to_broadcaster_user_id: "45678",
      to_broadcaster_user_login: "target",
      to_broadcaster_user_name: "Target",
      viewers: 25,
      raidUser: "Target",
      raidUserId: "45678",
      raidUserName: "target",
      raidUserProfileImageURL: "https://example.com/avatar.png",
      raidUserProfileImageEscaped: "https://example.com/avatar.png",
    };
  if (type === "channel.raid.start" || type === "channel.raid.cancelled") {
    const target = {
      user_id: "45678",
      user_login: "target",
      user_name: "Target",
    };
    return {
      ...identity,
      moderator_user_id: "12345",
      moderator_user_login: "channel",
      moderator_user_name: "Channel",
      source_broadcaster_user_id: "12345",
      source_broadcaster_user_login: "channel",
      source_broadcaster_user_name: "Channel",
      action: type === "channel.raid.start" ? "raid" : "unraid",
      ...(type === "channel.raid.start"
        ? { raid: { ...target, viewer_count: 25 }, viewers: 25 }
        : { unraid: target }),
      raidUser: "Target",
      raidUserId: "45678",
      raidUserName: "target",
      raidUserProfileImageURL: "https://example.com/avatar.png",
      raidUserProfileImageEscaped: "https://example.com/avatar.png",
    };
  }
  return {
    ...identity,
    ...host,
    session_id: "session-example",
    "host.userId": "45678",
    "host.userLogin": "host",
    "host.userName": "Host",
    "host.isModerator": false,
    "host.isSubscribed": true,
    "host.isVip": false,
    ...(type === "channel.shared_chat.end"
      ? {}
      : {
          participants: [
            {
              broadcaster_user_id: "12345",
              broadcaster_user_login: "channel",
              broadcaster_user_name: "Channel",
            },
            {
              broadcaster_user_id: "45678",
              broadcaster_user_login: "host",
              broadcaster_user_name: "Host",
            },
          ],
        }),
  };
}
export const twitchChannelCoordinationExamples = Object.fromEntries(
  twitchChannelCoordinationEventNames.map((type) => [
    type,
    twitchChannelCoordinationExample(type),
  ]),
) as Record<
  TwitchChannelCoordinationEvent,
  ReturnType<typeof twitchChannelCoordinationExample>
>;
