import * as Schema from "effect/Schema";
import {
  YoutubeModerationIdentitySchema,
  YoutubeModeFieldsSchema,
  isProviderTimestamp,
  youtubeSponsorOnlyStartedEvent,
  youtubeSponsorOnlyEndedEvent,
  type YoutubeModeEvent,
  type YoutubeModeFields,
} from "@stream3/contracts";
import {
  youtubeEventFields,
  type YoutubeEventContext,
} from "./youtube-event-fields";

export const youtubeModeProviderTypes = [
  "sponsorOnlyModeStartedEvent",
  "sponsorOnlyModeEndedEvent",
] as const;
export type YoutubeModeProviderType = (typeof youtubeModeProviderTypes)[number];
export function isYoutubeModeType(
  type: string,
): type is YoutubeModeProviderType {
  return youtubeModeProviderTypes.some((candidate) => candidate === type);
}
export function youtubeModeEvent(
  type: YoutubeModeProviderType,
): YoutubeModeEvent {
  switch (type) {
    case "sponsorOnlyModeStartedEvent":
      return youtubeSponsorOnlyStartedEvent;
    case "sponsorOnlyModeEndedEvent":
      return youtubeSponsorOnlyEndedEvent;
  }
}
const payloadSchema = Schema.Struct({
  id: YoutubeModerationIdentitySchema,
  snippet: Schema.Struct({
    type: Schema.Literals(youtubeModeProviderTypes),
    liveChatId: YoutubeModerationIdentitySchema,
    publishedAt: Schema.String.check(
      Schema.isMaxLength(100),
      Schema.makeFilter(isProviderTimestamp),
    ),
  }),
});
export type YoutubeModeSelectedPayload = typeof payloadSchema.Type;
export type YoutubeModeProjection = {
  readonly payload: YoutubeModeSelectedPayload;
  readonly eventType: YoutubeModeEvent;
  readonly fields: YoutubeModeFields;
};
export class YoutubeModePayloadError extends Error {
  constructor() {
    super(
      "YouTube sponsor-only notification requires a supported type, consistent chat identity and original timestamp.",
    );
  }
}
/** Each notification stands alone; this projection does not infer current mode state. */
export function projectYoutubeMode(
  type: YoutubeModeProviderType,
  value: unknown,
  context: YoutubeEventContext,
): YoutubeModeProjection {
  try {
    const payload = Schema.decodeUnknownSync(payloadSchema)(value);
    if (payload.snippet.type !== type) throw new YoutubeModePayloadError();
    const fields = Schema.decodeUnknownSync(YoutubeModeFieldsSchema)({
      ...youtubeEventFields(payload, context),
      providerType: type,
      status: type === "sponsorOnlyModeStartedEvent" ? "enabled" : "disabled",
    });
    return { payload, eventType: youtubeModeEvent(type), fields };
  } catch {
    throw new YoutubeModePayloadError();
  }
}
