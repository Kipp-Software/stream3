import type {
  ChatMessage,
  ChatPlatform,
  PlatformEvent,
} from "@stream3/contracts";
import {
  kickMessageId,
  normalizeKickLogin,
  KickKnownUserSchema,
  KickChatMessageWireSchema,
  YoutubeModerationIdentitySchema,
} from "@stream3/contracts";
import { isProviderTimestamp } from "@stream3/providers/provider-time";
import * as Schema from "effect/Schema";

/** Internal account callback capability; never serialize into authored input fields. */
export type ChatAuthority = {
  provider: ChatPlatform;
  accountId: string;
  channelId: string;
  /** A monitored YouTube chat may belong to another broadcast on this account. */
  broadcastId?: string;
  isCurrent: () => boolean;
};
export type EventChatBinding = Omit<ChatAuthority, "provider">;
const id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200));
const numericId = Schema.Union([
  id.check(
    Schema.makeFilter(
      (value) =>
        /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value)),
    ),
  ),
  Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
  ),
]);
const timestamp = Schema.String.check(Schema.makeFilter(isProviderTimestamp));
const twitch = Schema.decodeUnknownSync(
  Schema.Struct({
    message_id: id,
    chatter_user_id: id,
    chatter_user_login: Schema.optional(Schema.Unknown),
    broadcaster_user_id: id,
  }),
);
const youtube = Schema.decodeUnknownSync(
  Schema.Struct({
    id: YoutubeModerationIdentitySchema,
    snippet: Schema.Struct({
      liveChatId: YoutubeModerationIdentitySchema,
      publishedAt: timestamp,
      authorChannelId: Schema.optional(YoutubeModerationIdentitySchema),
    }),
    authorDetails: Schema.optional(
      Schema.Struct({
        channelId: Schema.optional(YoutubeModerationIdentitySchema),
      }),
    ),
  }),
);
const kick = Schema.decodeUnknownSync(
  Schema.Struct({
    message_id: id.check(Schema.makeFilter(kickMessageId)),
    created_at: timestamp,
    broadcaster: Schema.Struct({ user_id: numericId }),
    sender: Schema.Struct({
      user_id: numericId,
      username: Schema.optional(Schema.Unknown),
      channel_slug: Schema.optional(Schema.Unknown),
      identity: KickChatMessageWireSchema.fields.sender.fields.identity,
    }),
  }),
);

/** Display normalization may repair timestamps or truncate IDs. Such repairs cannot authorize durable history. */
export function authenticatedChatTime(
  event: PlatformEvent,
  message: ChatMessage,
  authority: ChatAuthority,
): number {
  try {
    let rawUsername: unknown;
    let messageId: string,
      userId: string,
      channelId: string,
      observedAt: number;
    switch (authority.provider) {
      case "twitch": {
        const value = twitch(event.payload);
        messageId = value.message_id;
        userId = value.chatter_user_id;
        rawUsername = value.chatter_user_login;
        channelId = value.broadcaster_user_id;
        observedAt = event.observedAt;
        break;
      }
      case "youtube": {
        const value = youtube(event.payload);
        messageId = value.id;
        const detailsId = value.authorDetails?.channelId,
          snippetId = value.snippet.authorChannelId;
        if (
          detailsId !== undefined &&
          snippetId !== undefined &&
          detailsId !== snippetId
        )
          throw Error();
        const sender = detailsId ?? snippetId;
        if (!sender) throw Error();
        userId = sender;
        channelId = value.snippet.liveChatId;
        observedAt = Date.parse(value.snippet.publishedAt);
        break;
      }
      case "kick": {
        const value = kick(event.payload);
        messageId = value.message_id;
        userId = String(value.sender.user_id);
        rawUsername = value.sender.username;
        channelId = String(value.broadcaster.user_id);
        observedAt = Date.parse(value.created_at);
        break;
      }
    }
    if (
      (message.username !== undefined && message.username !== rawUsername) ||
      event.sourceId !== authority.provider ||
      message.platform !== authority.provider ||
      channelId !== authority.channelId ||
      message.channelId !== channelId ||
      message.authorId !== userId ||
      message.providerMessageId !== messageId ||
      message.id !== `${authority.provider}:${channelId}:${messageId}` ||
      !Number.isSafeInteger(observedAt) ||
      observedAt < 0 ||
      message.timestamp !== observedAt
    )
      throw new Error();
    return observedAt;
  } catch {
    throw new Error(
      "Authenticated chat identity or timestamp is invalid. Reconnect if delivery cannot recover.",
    );
  }
}

export function authenticatedKickChatUser(
  event: PlatformEvent,
  message: ChatMessage,
  authority: ChatAuthority,
) {
  if (
    event.test ||
    event.type !== "chat.message.sent" ||
    authority.provider !== "kick"
  )
    throw new Error("Kick user history requires authenticated chat.");
  const observedAt = authenticatedChatTime(event, message, authority);
  const raw = kick(event.payload);
  if (typeof raw.sender.username !== "string")
    throw new Error("Kick chat username is unavailable for user history.");
  const supplied = raw.sender.channel_slug;
  const login =
    supplied === undefined
      ? normalizeKickLogin(raw.sender.username)
      : typeof supplied === "string"
        ? normalizeKickLogin(supplied)
        : undefined;
  if (!login) throw new Error("Kick chat supplied an invalid user login.");
  const badges = raw.sender.identity?.badges;
  const kinds = new Set(badges?.map((badge) => badge.type));
  const user = Schema.decodeUnknownSync(KickKnownUserSchema)({
    id: String(raw.sender.user_id),
    name: raw.sender.username,
    login,
    platform: "kick",
    ...(badges === undefined
      ? {}
      : {
          role:
            String(raw.sender.user_id) === authority.accountId
              ? 4
              : kinds.has("moderator")
                ? 3
                : kinds.has("vip")
                  ? 2
                  : 1,
          isSubscribed: kinds.has("subscriber"),
        }),
  });
  return { user, observedAt };
}
