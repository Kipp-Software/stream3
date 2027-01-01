import * as Schema from "effect/Schema";
import {
  YoutubeModerationIdentitySchema,
  YoutubeSuperChatFieldsSchema,
  YoutubeSuperStickerFieldsSchema,
  youtubeSuperChatEvent,
  youtubeSuperStickerEvent,
  youtubeSupportMicrosMaximum,
  type Activity,
  type YoutubeSupportEventType,
  type YoutubeSupportFields,
} from "@stream3/contracts";
import { isProviderTimestamp } from "./provider-time";
import { charityMajorAmount } from "./twitch-charity-money";
import {
  YoutubeEventAuthorSchema,
  youtubeEventSnippetFields,
  youtubeEventAuthorId,
  youtubeEventFields,
  type YoutubeEventContext,
} from "./youtube-event-fields";
const text = (maximum: number) =>
  Schema.String.check(Schema.isMaxLength(maximum));
const nonempty = (maximum: number) =>
  text(maximum).check(Schema.isMinLength(1));
const id = YoutubeModerationIdentitySchema;
const integer = (minimum: number, maximum: number) =>
  Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum, maximum }));
const micros = Schema.String.check(
  Schema.isPattern(/^(?:0|[1-9][0-9]*)$/),
  Schema.isMaxLength(20),
  Schema.makeFilter((value) => BigInt(value) <= 18446744073709551615n),
);
const money = {
  amountMicros: micros,
  currency: Schema.String.check(Schema.isPattern(/^[A-Z]{3}$/)),
  amountDisplayString: nonempty(200),
  tier: Schema.optional(integer(0, 4294967295)),
};
const chat = Schema.Struct({
  id,
  snippet: Schema.Struct({
    ...youtubeEventSnippetFields,
    type: Schema.Literal("superChatEvent"),
    superChatDetails: Schema.Struct({
      ...money,
      userComment: Schema.optional(text(2000)),
    }),
  }),
  authorDetails: Schema.optional(YoutubeEventAuthorSchema),
});
const sticker = Schema.Struct({
  id,
  snippet: Schema.Struct({
    ...youtubeEventSnippetFields,
    type: Schema.Literal("superStickerEvent"),
    superStickerDetails: Schema.Struct({
      ...money,
      superStickerMetadata: Schema.optional(
        Schema.Struct({
          stickerId: Schema.optional(id),
          altText: Schema.optional(text(2000)),
          language: Schema.optional(nonempty(100)),
        }),
      ),
    }),
  }),
  authorDetails: Schema.optional(YoutubeEventAuthorSchema),
});
export const youtubeSupportProviderTypes = [
  "superChatEvent",
  "superStickerEvent",
] as const;
export type YoutubeSupportProviderType =
  (typeof youtubeSupportProviderTypes)[number];
export function isYoutubeSupportType(
  type: string,
): type is YoutubeSupportProviderType {
  return youtubeSupportProviderTypes.some((candidate) => candidate === type);
}
export type YoutubeSupportContext = YoutubeEventContext;
export type YoutubeSupportActivity = Partial<Activity> & {
  type: "super_chat" | "super_sticker";
};
export type YoutubeSupportSelectedPayload =
  | typeof chat.Type
  | typeof sticker.Type;
export type YoutubeSupportProjection = {
  readonly eventType: YoutubeSupportEventType;
  readonly fields: YoutubeSupportFields;
  readonly activity: YoutubeSupportActivity;
  readonly payload: YoutubeSupportSelectedPayload;
};
export class YoutubeSupportPayloadError extends Error {
  constructor() {
    super(
      "YouTube support details are invalid or exceed the supported identity, text or exact monetary bounds.",
    );
  }
}
function decode(type: YoutubeSupportProviderType, payload: unknown) {
  const wire =
    type === "superChatEvent"
      ? Schema.decodeUnknownSync(chat)(payload)
      : Schema.decodeUnknownSync(sticker)(payload);
  if (!isProviderTimestamp(wire.snippet.publishedAt))
    throw new YoutubeSupportPayloadError();
  const details =
    "superChatDetails" in wire.snippet
      ? wire.snippet.superChatDetails
      : wire.snippet.superStickerDetails;
  const exact = BigInt(details.amountMicros);
  if (exact > BigInt(youtubeSupportMicrosMaximum))
    throw new YoutubeSupportPayloadError();
  const microAmount = Number(exact),
    amount = charityMajorAmount(microAmount, 6);
  return {
    wire,
    details,
    microAmount,
    amount,
    authorId: youtubeEventAuthorId(wire),
    metadata:
      "superStickerMetadata" in details
        ? details.superStickerMetadata
        : undefined,
    comment: "userComment" in details ? details.userComment : undefined,
  };
}
function activityFrom(
  selected: ReturnType<typeof decode>,
): YoutubeSupportActivity {
  const { wire, details, amount, authorId, metadata, comment } = selected;
  return {
    type:
      wire.snippet.type === "superChatEvent" ? "super_chat" : "super_sticker",
    channelId: wire.snippet.liveChatId,
    resourceId: wire.id,
    actor:
      authorId !== undefined ? { provider: "youtube", userId: authorId } : null,
    ...(wire.authorDetails?.displayName !== undefined
      ? { name: wire.authorDetails.displayName }
      : {}),
    amount,
    currency: details.currency,
    ...(comment !== undefined || metadata?.altText !== undefined
      ? { message: comment ?? metadata?.altText }
      : {}),
    fields: {
      amount_display: details.amountDisplayString,
      ...(details.tier !== undefined ? { support_level: details.tier } : {}),
      ...(metadata?.stickerId !== undefined
        ? { sticker_id: metadata.stickerId }
        : {}),
    },
  };
}
export function projectYoutubeSupportActivity(
  type: YoutubeSupportProviderType,
  payload: unknown,
): YoutubeSupportActivity {
  try {
    return activityFrom(decode(type, payload));
  } catch {
    throw new YoutubeSupportPayloadError();
  }
}
/** One selected wire decode supplies both the canonical activity and public source aliases. */
export function projectYoutubeSupport(
  type: YoutubeSupportProviderType,
  payload: unknown,
  context: YoutubeSupportContext,
): YoutubeSupportProjection {
  try {
    const selected = decode(type, payload),
      { wire, details, microAmount, amount, metadata, comment } = selected;
    const base = {
      ...youtubeEventFields(wire, context),
      providerType: type,
      amount: details.amountDisplayString,
      microAmount,
      amount_micros: details.amountMicros,
      amount_value: amount,
      currencyCode: details.currency,
      ...(details.tier !== undefined ? { tier: details.tier } : {}),
    };
    const fields: YoutubeSupportFields =
      type === "superChatEvent"
        ? Schema.decodeUnknownSync(YoutubeSuperChatFieldsSchema)({
            ...base,
            ...(comment !== undefined ? { message: comment } : {}),
          })
        : Schema.decodeUnknownSync(YoutubeSuperStickerFieldsSchema)({
            ...base,
            sticker_image_status: "unavailable",
            ...(metadata?.stickerId !== undefined
              ? { stickerId: metadata.stickerId }
              : {}),
            ...(metadata?.altText !== undefined
              ? { stickerAltText: metadata.altText }
              : {}),
            ...(metadata?.language !== undefined
              ? { stickerLanguage: metadata.language }
              : {}),
          });
    return {
      eventType:
        type === "superChatEvent"
          ? youtubeSuperChatEvent
          : youtubeSuperStickerEvent,
      fields,
      activity: activityFrom(selected),
      payload: wire,
    };
  } catch {
    throw new YoutubeSupportPayloadError();
  }
}
