import * as Schema from "effect/Schema";
import { YoutubeModerationIdentitySchema } from "@stream3/contracts";
const text = (maximum: number) =>
  Schema.String.check(Schema.isMaxLength(maximum));
const nonempty = (maximum: number) =>
  text(maximum).check(Schema.isMinLength(1));
const id = YoutubeModerationIdentitySchema;
export const youtubeEventImageSchema = nonempty(2000).check(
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
export const YoutubeEventAuthorSchema = Schema.Struct({
  channelId: Schema.optional(id),
  displayName: Schema.optional(nonempty(200)),
  profileImageUrl: Schema.optional(youtubeEventImageSchema),
  isVerified: Schema.optional(Schema.Boolean),
  isChatOwner: Schema.optional(Schema.Boolean),
  isChatSponsor: Schema.optional(Schema.Boolean),
  isChatModerator: Schema.optional(Schema.Boolean),
});
export const youtubeEventSnippetFields = {
  liveChatId: id,
  publishedAt: nonempty(100),
  displayMessage: Schema.optional(text(2000)),
  authorChannelId: Schema.optional(id),
};
export type YoutubeEventContext = {
  readonly accountId: string;
  readonly liveChatId: string;
  readonly broadcastId?: string;
};
type Wire = {
  readonly id: string;
  readonly snippet: {
    readonly liveChatId: string;
    readonly publishedAt: string;
    readonly authorChannelId?: string;
  };
  readonly authorDetails?: typeof YoutubeEventAuthorSchema.Type;
};
export function youtubeEventAuthorId(
  wire: Pick<Wire, "authorDetails"> & {
    readonly snippet: Pick<Wire["snippet"], "authorChannelId">;
  },
): string | undefined {
  if (
    wire.authorDetails?.channelId !== undefined &&
    wire.snippet.authorChannelId !== undefined &&
    wire.authorDetails.channelId !== wire.snippet.authorChannelId
  )
    throw Error("Conflicting YouTube author identity.");
  return wire.authorDetails?.channelId ?? wire.snippet.authorChannelId;
}
/** Shared public aliases never invent a login, membership history or broadcaster profile. */
export function youtubeEventFields(wire: Wire, context: YoutubeEventContext) {
  Schema.decodeUnknownSync(
    Schema.Struct({
      accountId: id,
      liveChatId: id,
      broadcastId: Schema.optional(id),
    }),
  )(context);
  if (wire.snippet.liveChatId !== context.liveChatId)
    throw Error("YouTube chat identity changed.");
  const author = wire.authorDetails,
    authorId = youtubeEventAuthorId(wire);
  return {
    account_id: context.accountId,
    broadcaster_user_id: context.accountId,
    broadcastUserId: context.accountId,
    channel_id: context.liveChatId,
    ...(context.broadcastId !== undefined
      ? {
          broadcastId: context.broadcastId,
          "broadcast.id": context.broadcastId,
        }
      : {}),
    messageId: wire.id,
    publishedAt: wire.snippet.publishedAt,
    ...(authorId !== undefined
      ? { userId: authorId, userType: "youtube" as const }
      : {}),
    ...(author?.displayName !== undefined
      ? { author_display_name: author.displayName, user: author.displayName }
      : {}),
    ...(author?.profileImageUrl !== undefined
      ? {
          author_profile_image_url: author.profileImageUrl,
          userProfileUrl: author.profileImageUrl,
        }
      : {}),
    ...(author?.isVerified !== undefined
      ? { isVerified: author.isVerified }
      : {}),
    ...(author?.isChatOwner !== undefined
      ? { isChatOwner: author.isChatOwner }
      : {}),
    ...(author?.isChatSponsor !== undefined
      ? {
          isChatSponsor: author.isChatSponsor,
          userIsSponsor: author.isChatSponsor,
        }
      : {}),
    ...(author?.isChatModerator !== undefined
      ? {
          isChatModerator: author.isChatModerator,
          isModerator: author.isChatModerator,
        }
      : {}),
  };
}
