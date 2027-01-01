import * as Schema from "effect/Schema";
import {
  YoutubeModerationIdentitySchema,
  YoutubeBanDurationExactSchema,
  YoutubeModerationFieldsSchema,
  YoutubeModerationChannelUrlSchema,
  isProviderTimestamp,
  youtubeUserBannedEvent,
  youtubeUserTimedOutEvent,
  type YoutubeModerationEvent,
  type YoutubeModerationFields,
} from "@stream3/contracts";
import {
  YoutubeEventAuthorSchema,
  youtubeEventImageSchema,
  youtubeEventAuthorId,
  youtubeEventFields,
  type YoutubeEventContext,
} from "./youtube-event-fields";

const id = YoutubeModerationIdentitySchema;
const envelopeSchema = Schema.Struct({
  id,
  authorDetails: Schema.optional(Schema.Unknown),
  snippet: Schema.Struct({
    type: Schema.Literal("userBannedEvent"),
    liveChatId: id,
    publishedAt: Schema.String.check(
      Schema.isMaxLength(100),
      Schema.makeFilter(isProviderTimestamp),
    ),
    authorChannelId: Schema.optional(Schema.Unknown),
    userBannedDetails: Schema.Struct({
      banType: Schema.optional(Schema.Unknown),
      banDurationSeconds: Schema.optional(Schema.Unknown),
      bannedUserDetails: Schema.Struct({
        channelId: id,
        displayName: Schema.optional(Schema.Unknown),
        profileImageUrl: Schema.optional(Schema.Unknown),
        channelUrl: Schema.optional(Schema.Unknown),
      }),
    }),
  }),
});
const sourceSchema = Schema.Struct({
  target: Schema.Struct({
    channelId: id,
    displayName: Schema.optional(Schema.String.check(Schema.isMaxLength(200))),
    profileImageUrl: Schema.optional(youtubeEventImageSchema),
    channelUrl: Schema.optional(YoutubeModerationChannelUrlSchema),
  }),
  authorDetails: Schema.optional(
    Schema.Struct({
      ...YoutubeEventAuthorSchema.fields,
      channelUrl: Schema.optional(YoutubeModerationChannelUrlSchema),
    }),
  ),
  authorChannelId: Schema.optional(id),
});
export function isYoutubeModerationType(
  type: string,
): type is "userBannedEvent" {
  return type === "userBannedEvent";
}
export type YoutubeModerationCleanupPayload = {
  readonly id: string;
  readonly snippet: {
    readonly type: "userBannedEvent";
    readonly liveChatId: string;
    readonly publishedAt: string;
    readonly userBannedDetails: {
      readonly bannedUserDetails: { readonly channelId: string };
    };
  };
};
export type YoutubeModerationSelectedPayload = {
  readonly id: string;
  readonly authorDetails?: (typeof sourceSchema.Type)["authorDetails"];
  readonly snippet: YoutubeModerationCleanupPayload["snippet"] & {
    readonly authorChannelId?: string;
    readonly userBannedDetails: {
      readonly bannedUserDetails: (typeof sourceSchema.Type)["target"];
      readonly banType: "permanent" | "temporary";
      readonly banDurationSeconds?: string;
    };
  };
};
export type YoutubeModerationProjection = {
  readonly payload: YoutubeModerationSelectedPayload;
  readonly eventType: YoutubeModerationEvent;
  readonly fields: YoutubeModerationFields;
};
export class YoutubeModerationPayloadError extends Error {
  constructor() {
    super(
      "YouTube moderation requires consistent supported public identities, original timestamp, ban classification and exact duration fields.",
    );
  }
}
export type YoutubeModerationSource =
  | {
      readonly status: "valid";
      readonly projection: YoutubeModerationProjection;
    }
  | {
      readonly status: "invalid";
      readonly error: YoutubeModerationPayloadError;
    };
export type YoutubeModerationDecoded = {
  readonly cleanup: YoutubeModerationCleanupPayload;
  readonly source: YoutubeModerationSource;
};
function duration(value: unknown): string | undefined {
  if (value === undefined) return;
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value) || value < 0)
      throw new YoutubeModerationPayloadError();
    return String(value);
  }
  return Schema.decodeUnknownSync(YoutubeBanDurationExactSchema)(value);
}
/** Decode the cleanup envelope once. Unsupported source metadata cannot undo validated cleanup. */
export function projectYoutubeModeration(
  value: unknown,
  context: YoutubeEventContext,
): YoutubeModerationDecoded {
  let envelope: typeof envelopeSchema.Type;
  let cleanup: YoutubeModerationCleanupPayload;
  let base: ReturnType<typeof youtubeEventFields>;
  try {
    envelope = Schema.decodeUnknownSync(envelopeSchema)(value);
    cleanup = {
      id: envelope.id,
      snippet: {
        type: "userBannedEvent",
        liveChatId: envelope.snippet.liveChatId,
        publishedAt: envelope.snippet.publishedAt,
        userBannedDetails: {
          bannedUserDetails: {
            channelId:
              envelope.snippet.userBannedDetails.bannedUserDetails.channelId,
          },
        },
      },
    };
    base = youtubeEventFields(cleanup, context);
  } catch {
    throw new YoutubeModerationPayloadError();
  }
  try {
    const details = envelope.snippet.userBannedDetails;
    const banType =
      details.banType === "PERMANENT" || details.banType === "permanent"
        ? "permanent"
        : details.banType === "TEMPORARY" || details.banType === "temporary"
          ? "temporary"
          : undefined;
    if (!banType) throw new YoutubeModerationPayloadError();
    const exact = duration(details.banDurationSeconds);
    if (banType === "permanent" && exact !== undefined && exact !== "0")
      throw new YoutubeModerationPayloadError();
    const source = Schema.decodeUnknownSync(sourceSchema)({
      target: details.bannedUserDetails,
      ...(envelope.authorDetails === undefined
        ? {}
        : { authorDetails: envelope.authorDetails }),
      ...(envelope.snippet.authorChannelId === undefined
        ? {}
        : { authorChannelId: envelope.snippet.authorChannelId }),
    });
    const moderatorId = youtubeEventAuthorId({
      authorDetails: source.authorDetails,
      snippet: { authorChannelId: source.authorChannelId },
    });
    const author = source.authorDetails,
      target = source.target;
    const numeric =
      exact !== undefined && BigInt(exact) <= BigInt(Number.MAX_SAFE_INTEGER)
        ? Number(exact)
        : undefined;
    const fields = Schema.decodeUnknownSync(YoutubeModerationFieldsSchema)({
      ...base,
      eventId: envelope.id,
      providerType: "userBannedEvent",
      banType,
      "targetUser.id": target.channelId,
      ...(target.displayName === undefined
        ? {}
        : { "targetUser.name": target.displayName }),
      ...(target.profileImageUrl === undefined
        ? {}
        : { "targetUser.profileImageUrl": target.profileImageUrl }),
      ...(target.channelUrl === undefined
        ? {}
        : { "targetUser.url": target.channelUrl }),
      ...(moderatorId === undefined ? {} : { "moderator.id": moderatorId }),
      ...(author?.displayName === undefined
        ? {}
        : { "moderator.name": author.displayName }),
      ...(author?.profileImageUrl === undefined
        ? {}
        : { "moderator.profileImageUrl": author.profileImageUrl }),
      ...(author?.channelUrl === undefined
        ? {}
        : { "moderator.url": author.channelUrl }),
      ...(author?.isVerified === undefined
        ? {}
        : { "moderator.isVerified": author.isVerified }),
      ...(author?.isChatOwner === undefined
        ? {}
        : { "moderator.isOwner": author.isChatOwner }),
      ...(author?.isChatModerator === undefined
        ? {}
        : { "moderator.isModerator": author.isChatModerator }),
      ...(author?.isChatSponsor === undefined
        ? {}
        : { "moderator.isSponsor": author.isChatSponsor }),
      ...(exact === undefined ? {} : { ban_duration_exact: exact }),
      ...(banType === "permanent"
        ? { banDuration: 0, duration_status: "available" }
        : exact === undefined
          ? { duration_status: "unavailable" }
          : numeric === undefined
            ? { duration_status: "outside-safe-range" }
            : {
                banDuration: numeric,
                duration: numeric,
                duration_status: "available",
              }),
    });
    const payload: YoutubeModerationSelectedPayload = {
      id: envelope.id,
      ...(source.authorDetails === undefined
        ? {}
        : { authorDetails: source.authorDetails }),
      snippet: {
        type: "userBannedEvent",
        liveChatId: envelope.snippet.liveChatId,
        publishedAt: envelope.snippet.publishedAt,
        ...(source.authorChannelId === undefined
          ? {}
          : { authorChannelId: source.authorChannelId }),
        userBannedDetails: {
          bannedUserDetails: target,
          banType,
          ...(exact === undefined ? {} : { banDurationSeconds: exact }),
        },
      },
    };
    return {
      cleanup,
      source: {
        status: "valid",
        projection: {
          payload,
          eventType:
            banType === "permanent"
              ? youtubeUserBannedEvent
              : youtubeUserTimedOutEvent,
          fields,
        },
      },
    };
  } catch {
    return {
      cleanup,
      source: { status: "invalid", error: new YoutubeModerationPayloadError() },
    };
  }
}
