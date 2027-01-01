import { inputTextFacts } from "./input-text-facts.ts";
import * as Schema from "effect/Schema";
import {
  AutomationRuntimeFieldsSchema,
  isAutomationValue,
  KickChatMessageWireSchema,
  KickChatMessageOriginFieldsSchema,
  KickChatMessageFieldsSchema,
  kickChatMessageEmoteLimit,
  normalizeKickLogin,
  type KickChatMessageOriginFields,
  type AutomationValue,
} from "@stream3/contracts";
import { isProviderTimestamp } from "./provider-time";
export class KickChatMessagePayloadError extends Error {
  constructor() {
    super(
      "Kick chat source metadata is invalid or exceeds supported complete-list bounds.",
    );
    this.name = "KickChatMessagePayloadError";
  }
}
function facts(
  origin: KickChatMessageOriginFields,
): Record<string, AutomationValue> {
  if (!isProviderTimestamp(origin.created_at))
    throw new KickChatMessagePayloadError();
  const emotes: Array<{ text: string; id: number; url: string }> = [];
  const stripped = origin.raw_message.replace(
    /\[emote:(\d{1,20}):([^\]\r\n]{1,100})\]/gu,
    (_marker, id: string, text: string) => {
      const value = Number(id);
      if (
        !Number.isSafeInteger(value) ||
        value <= 0 ||
        emotes.length >= kickChatMessageEmoteLimit
      )
        throw new KickChatMessagePayloadError();
      emotes.push({
        text,
        id: value,
        url: `https://files.kick.com/emotes/${value}/fullsize`,
      });
      return "";
    },
  );
  const badges = origin.sender_badges;
  const kinds = new Set(badges?.map((badge) => badge.type));
  const color = origin.sender_color;
  const fields = {
    account_id: origin.channel_id,
    broadcaster_user_id: origin.channel_id,
    channel_id: origin.channel_id,
    observed_at: new Date(Date.parse(origin.created_at)).toISOString(),
    created_at: origin.created_at,
    broadcastUserId: origin.channel_id,
    ...(origin.broadcaster_username !== undefined
      ? {
          broadcastUser: origin.broadcaster_username,
          broadcastUsername: origin.broadcaster_username,
        }
      : {}),
    ...(origin.broadcaster_profile_image !== undefined
      ? { broadcastUserProfileImage: origin.broadcaster_profile_image }
      : {}),
    user: origin.username,
    userId: origin.user_id,
    ...(origin.sender_login ? { userName: origin.sender_login } : {}),
    userType: "kick",
    user_login_status: origin.sender_login ? "available" : "unavailable",
    messageId: origin.message_id,
    message: origin.raw_message,
    messageStripped: stripped,
    rawInput: origin.raw_message,
    rawInputUrlEncoded: encodeURIComponent(origin.raw_message),
    "input.count": origin.raw_message.split(" ").length,
    ...(color !== undefined ? { color } : {}),
    ...(color
      ? {
          colorR: String(parseInt(color.slice(1, 3), 16)),
          colorG: String(parseInt(color.slice(3, 5), 16)),
          colorB: String(parseInt(color.slice(5, 7), 16)),
        }
      : {}),
    color_status: color ? "available" : "unavailable",
    emotes,
    emoteCount: emotes.length,
    ...(badges
      ? {
          badge: badges.map((badge) => ({
            id: badge.type,
            name: badge.text,
            ...(badge.count === undefined ? {} : { count: badge.count }),
          })),
          badgeCount: badges.length,
          isModerator: kinds.has("moderator"),
          isSubscribed: kinds.has("subscriber"),
        }
      : {}),
    badge_status: badges ? "available" : "unavailable",
    badge_artwork_status: "unavailable",
    internal_status: "unavailable",
  };
  const complete = { ...fields, ...inputTextFacts(origin.raw_message) };
  if (
    isAutomationValue(complete) &&
    Schema.is(AutomationRuntimeFieldsSchema)(complete)
  )
    return complete;
  const overflow = { ...fields, input_words_status: "overflow" };
  return isAutomationValue(overflow) &&
    Schema.is(AutomationRuntimeFieldsSchema)(overflow)
    ? overflow
    : fields;
}
/** Raw immutable facts, not the display's truncated emote fragments, own source automation fields. */
export function projectKickChatMessage(value: unknown, observedAt: number) {
  try {
    const wire = Schema.decodeUnknownSync(KickChatMessageWireSchema)(value);
    if (
      !isProviderTimestamp(wire.created_at) ||
      Date.parse(wire.created_at) !== observedAt
    )
      throw new KickChatMessagePayloadError();
    const login =
      wire.sender.channel_slug === undefined
        ? undefined
        : normalizeKickLogin(wire.sender.channel_slug);
    if (wire.sender.channel_slug !== undefined && !login)
      throw new KickChatMessagePayloadError();
    const originFields = Schema.decodeUnknownSync(
      KickChatMessageOriginFieldsSchema,
    )({
      message_id: wire.message_id,
      channel_id: String(wire.broadcaster.user_id),
      user_id: String(wire.sender.user_id),
      username: wire.sender.username,
      message: wire.content,
      raw_message: wire.content,
      created_at: wire.created_at,
      ...(wire.broadcaster.username === undefined
        ? {}
        : { broadcaster_username: wire.broadcaster.username }),
      ...(wire.broadcaster.profile_picture === undefined
        ? {}
        : { broadcaster_profile_image: wire.broadcaster.profile_picture }),
      ...(login ? { sender_login: login } : {}),
      ...(wire.sender.identity?.username_color === undefined
        ? {}
        : { sender_color: wire.sender.identity.username_color }),
      ...(wire.sender.identity?.badges === undefined
        ? {}
        : { sender_badges: wire.sender.identity.badges }),
    });
    const fields = Schema.decodeUnknownSync(KickChatMessageFieldsSchema)(
      facts(originFields),
    );
    Schema.decodeUnknownSync(AutomationRuntimeFieldsSchema)(originFields);
    Schema.decodeUnknownSync(AutomationRuntimeFieldsSchema)(fields);
    return {
      originFields,
      fields,
      userId: originFields.user_id,
      accountId: originFields.channel_id,
    };
  } catch {
    throw new KickChatMessagePayloadError();
  }
}
export function validateKickChatMessageSource(
  originValue: unknown,
  sourceValue: unknown,
  observedAt: number,
): void {
  try {
    const origin = Schema.decodeUnknownSync(KickChatMessageOriginFieldsSchema, {
      onExcessProperty: "error",
    })(originValue);
    const source = Schema.decodeUnknownSync(KickChatMessageFieldsSchema, {
      onExcessProperty: "error",
    })(sourceValue);
    const expected = Schema.decodeUnknownSync(KickChatMessageFieldsSchema)(
      facts(origin),
    );
    if (
      Date.parse(origin.created_at) !== observedAt ||
      JSON.stringify(source) !== JSON.stringify(expected)
    )
      throw new KickChatMessagePayloadError();
  } catch {
    throw new KickChatMessagePayloadError();
  }
}
