import * as Schema from "effect/Schema";
import { YoutubeModerationIdentitySchema } from "./youtube-moderation";

export const youtubeSuperChatEvent = "stream3.youtube.super_chat";
export const youtubeSuperStickerEvent = "stream3.youtube.super_sticker";
export const youtubeSupportEventTypes = [
  youtubeSuperChatEvent,
  youtubeSuperStickerEvent,
] as const;
export type YoutubeSupportEventType = (typeof youtubeSupportEventTypes)[number];
export const youtubeSupportReadScopes = [
  "https://www.googleapis.com/auth/youtube.readonly",
  "https://www.googleapis.com/auth/youtube",
  "https://www.googleapis.com/auth/youtube.force-ssl",
] as const;
export const youtubeSupportMicrosMaximum = Number.MAX_SAFE_INTEGER;
const text = (maximum: number) =>
  Schema.String.check(Schema.isMaxLength(maximum));
const nonempty = (maximum: number) =>
  text(maximum).check(Schema.isMinLength(1));
const unsigned = (maximum: number) =>
  Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 0, maximum }),
  );
const image = nonempty(2000).check(
  Schema.makeFilter((value) => {
    if (
      /[\p{Cc}\p{Cf}]/u.test(value) ||
      new TextEncoder().encode(value).byteLength > 2000
    )
      return false;
    try {
      const url = new URL(value);
      return url.protocol === "https:" && !url.username && !url.password;
    } catch {
      return false;
    }
  }),
);
export const youtubeEventCommonFields = {
  account_id: YoutubeModerationIdentitySchema,
  broadcaster_user_id: YoutubeModerationIdentitySchema,
  broadcastUserId: YoutubeModerationIdentitySchema,
  channel_id: YoutubeModerationIdentitySchema,
  broadcastId: Schema.optional(YoutubeModerationIdentitySchema),
  "broadcast.id": Schema.optional(YoutubeModerationIdentitySchema),
  messageId: YoutubeModerationIdentitySchema,
  publishedAt: nonempty(100),
  userId: Schema.optional(YoutubeModerationIdentitySchema),
  user: Schema.optional(nonempty(200)),
  userType: Schema.optional(Schema.Literal("youtube")),
  userProfileUrl: Schema.optional(image),
  isModerator: Schema.optional(Schema.Boolean),
  userIsSponsor: Schema.optional(Schema.Boolean),
  author_display_name: Schema.optional(nonempty(200)),
  author_profile_image_url: Schema.optional(image),
  isVerified: Schema.optional(Schema.Boolean),
  isChatOwner: Schema.optional(Schema.Boolean),
  isChatSponsor: Schema.optional(Schema.Boolean),
  isChatModerator: Schema.optional(Schema.Boolean),
};
/** Source-event reference for actions targeting the broadcast that emitted an event. */
const youtubeBroadcastField =
  "broadcastId" satisfies keyof typeof youtubeEventCommonFields;
export const youtubeBroadcastReference =
  `{{${youtubeBroadcastField}}}` as const;

const common = {
  ...youtubeEventCommonFields,
  amount: nonempty(200),
  microAmount: unsigned(youtubeSupportMicrosMaximum),
  amount_micros: nonempty(16).check(Schema.isPattern(/^(?:0|[1-9][0-9]*)$/)),
  amount_value: Schema.Number.check(
    Schema.isFinite(),
    Schema.isGreaterThanOrEqualTo(0),
  ),
  currencyCode: Schema.String.check(Schema.isPattern(/^[A-Z]{3}$/)),
  tier: Schema.optional(unsigned(4294967295)),
};
const consistent = (value: {
  account_id: string;
  broadcaster_user_id: string;
  broadcastUserId: string;
  microAmount: number;
  amount_micros: string;
  amount_value: number;
}) =>
  value.account_id === value.broadcaster_user_id &&
  value.account_id === value.broadcastUserId &&
  value.amount_micros === String(value.microAmount) &&
  value.amount_value === value.microAmount / 1000000;
export const YoutubeSuperChatFieldsSchema = Schema.Struct({
  ...common,
  providerType: Schema.Literal("superChatEvent"),
  message: Schema.optional(text(2000)),
}).check(Schema.makeFilter(consistent));
export const YoutubeSuperStickerFieldsSchema = Schema.Struct({
  ...common,
  providerType: Schema.Literal("superStickerEvent"),
  stickerId: Schema.optional(YoutubeModerationIdentitySchema),
  stickerAltText: Schema.optional(text(2000)),
  stickerLanguage: Schema.optional(nonempty(100)),
  sticker_image_status: Schema.Literal("unavailable"),
}).check(Schema.makeFilter(consistent));
export const YoutubeSupportFieldsSchema = Schema.Union([
  YoutubeSuperChatFieldsSchema,
  YoutubeSuperStickerFieldsSchema,
]);
export type YoutubeSuperChatFields = typeof YoutubeSuperChatFieldsSchema.Type;
export type YoutubeSuperStickerFields =
  typeof YoutubeSuperStickerFieldsSchema.Type;
export type YoutubeSupportFields =
  | YoutubeSuperChatFields
  | YoutubeSuperStickerFields;
export function isYoutubeSupportEvent(
  event: string,
): event is YoutubeSupportEventType {
  return youtubeSupportEventTypes.some((candidate) => candidate === event);
}
export function youtubeSupportMinimalExample(
  event: YoutubeSupportEventType,
): YoutubeSupportFields {
  const base = {
    account_id: "channel-owner",
    broadcaster_user_id: "channel-owner",
    broadcastUserId: "channel-owner",
    channel_id: "live-chat-example",
    messageId: "support-example",
    publishedAt: "2026-10-25T16:00:00.000Z",
    amount: "$5.00",
    microAmount: 5000000,
    amount_micros: "5000000",
    amount_value: 5,
    currencyCode: "USD",
  };
  return event === youtubeSuperChatEvent
    ? { ...base, providerType: "superChatEvent" }
    : {
        ...base,
        providerType: "superStickerEvent",
        sticker_image_status: "unavailable",
      };
}
export function youtubeSupportExample(
  event: YoutubeSupportEventType,
): YoutubeSupportFields {
  const base = {
    ...youtubeSupportMinimalExample(event),
    broadcastId: "broadcast-example",
    "broadcast.id": "broadcast-example",
    userId: "viewer-channel",
    user: "Viewer",
    userType: "youtube" as const,
    userProfileUrl: "https://example.com/viewer.png",
    isModerator: false,
    userIsSponsor: false,
    author_display_name: "Viewer",
    author_profile_image_url: "https://example.com/viewer.png",
    isVerified: false,
    isChatOwner: false,
    isChatSponsor: false,
    isChatModerator: false,
    tier: 2,
  };
  return event === youtubeSuperChatEvent
    ? Schema.decodeUnknownSync(YoutubeSuperChatFieldsSchema)({
        ...base,
        providerType: "superChatEvent",
        message: "Great stream!",
      })
    : Schema.decodeUnknownSync(YoutubeSuperStickerFieldsSchema)({
        ...base,
        providerType: "superStickerEvent",
        stickerId: "sticker-example",
        stickerAltText: "Thank you!",
        stickerLanguage: "en",
        sticker_image_status: "unavailable",
      });
}
export const youtubeSuperChatExample = Schema.decodeUnknownSync(
  YoutubeSuperChatFieldsSchema,
)(youtubeSupportExample(youtubeSuperChatEvent));
export const youtubeSuperStickerExample = Schema.decodeUnknownSync(
  YoutubeSuperStickerFieldsSchema,
)(youtubeSupportExample(youtubeSuperStickerEvent));
