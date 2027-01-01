import * as Schema from "effect/Schema";
import {
  AutomationRuntimeTextSchema,
  YoutubeModerationIdentitySchema,
  YoutubeChatMessageFieldsSchema,
  isProviderTimestamp,
  type YoutubeChatMessageFields,
} from "@stream3/contracts";
import {
  YoutubeEventAuthorSchema,
  youtubeEventImageSchema,
  youtubeEventFields,
  type YoutubeEventContext,
} from "./youtube-event-fields";

const id = YoutubeModerationIdentitySchema;
const wireSchema = Schema.Struct({
  id,
  authorDetails: Schema.optional(YoutubeEventAuthorSchema),
  snippet: Schema.Struct({
    type: Schema.Literal("textMessageEvent"),
    liveChatId: id,
    publishedAt: Schema.String.check(
      Schema.isMaxLength(100),
      Schema.makeFilter(isProviderTimestamp),
    ),
    authorChannelId: Schema.optional(id),
    displayMessage: Schema.optional(AutomationRuntimeTextSchema),
    hasDisplayContent: Schema.optional(Schema.Boolean),
    textMessageDetails: Schema.optional(
      Schema.Struct({
        messageText: Schema.optional(AutomationRuntimeTextSchema),
      }),
    ),
  }),
});
export type YoutubeChatMessageSelectedPayload = typeof wireSchema.Type;
export type YoutubeChatMessageProjection = {
  readonly payload: YoutubeChatMessageSelectedPayload;
  readonly fields: YoutubeChatMessageFields;
};
export function isYoutubeChatMessageType(
  type: string,
): type is "textMessageEvent" {
  return type === "textMessageEvent";
}
export class YoutubeChatMessagePayloadError extends Error {
  readonly reason: "invalid" | "overflow";
  constructor(reason: "invalid" | "overflow" = "invalid") {
    super(
      reason === "overflow"
        ? "YouTube message fields exceed the complete 64 KiB event namespace budget."
        : "YouTube message requires consistent supported identities, original timestamp and text within 10,000 Unicode characters.",
    );
    this.reason = reason;
  }
}
/** Normalize one raw origin independently of optional public Message field budgets. */
export function selectYoutubeChatMessage(
  value: unknown,
  context: YoutubeEventContext,
): YoutubeChatMessageSelectedPayload {
  try {
    const payload = Schema.decodeUnknownSync(wireSchema)(value);
    youtubeEventFields(payload, context);
    return payload;
  } catch {
    throw new YoutubeChatMessagePayloadError();
  }
}
/** The selected wire is already validated; only Message consumers require this namespace projection. */
export function projectYoutubeChatMessageFields(
  payload: YoutubeChatMessageSelectedPayload,
  context: YoutubeEventContext,
): YoutubeChatMessageFields {
  const snippet = payload.snippet;
  let common: ReturnType<typeof youtubeEventFields>;
  try {
    common = youtubeEventFields(payload, context);
  } catch {
    throw new YoutubeChatMessagePayloadError();
  }
  const fields = {
    ...common,
    providerType: "textMessageEvent" as const,
    ...(snippet.textMessageDetails?.messageText === undefined
      ? {}
      : { message: snippet.textMessageDetails.messageText }),
    ...(snippet.displayMessage === undefined
      ? {}
      : { display_message: snippet.displayMessage }),
    ...(snippet.hasDisplayContent === undefined
      ? {}
      : { has_display_content: snippet.hasDisplayContent }),
  };
  try {
    return Schema.decodeUnknownSync(YoutubeChatMessageFieldsSchema)(fields);
  } catch {
    throw new YoutubeChatMessagePayloadError("overflow");
  }
}
/** Existing source-only entry point preserves its selected payload and budget semantics. */
export function projectYoutubeChatMessage(
  value: unknown,
  context: YoutubeEventContext,
): YoutubeChatMessageProjection {
  const payload = selectYoutubeChatMessage(value, context);
  return { payload, fields: projectYoutubeChatMessageFields(payload, context) };
}

/** For authenticated chat commands only. Never derive the destination from viewer text. */
export function youtubeCommandFields(
  broadcastId: string,
  authorId: string,
  payload: unknown,
) {
  const author =
    payload && typeof payload === "object" && "authorDetails" in payload
      ? payload.authorDetails
      : undefined;
  const image =
    author &&
    typeof author === "object" &&
    "channelId" in author &&
    author.channelId === authorId &&
    "profileImageUrl" in author
      ? author.profileImageUrl
      : undefined;
  return {
    youtubeBroadcastId: Schema.decodeUnknownSync(id)(broadcastId),
    ...(Schema.is(youtubeEventImageSchema)(image)
      ? { author_profile_image_url: image }
      : {}),
  };
}
