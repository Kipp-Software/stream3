import * as Schema from "effect/Schema";
import { YoutubeModerationIdentitySchema } from "./youtube-moderation";
import type { AutomationPlatformOperation } from "../automation/automation-platform";

export type YoutubeBroadcasterInfoOperation = Extract<
  AutomationPlatformOperation,
  { type: "broadcaster-info-get"; provider: "youtube" }
>;
export const youtubeChannelTitleByteLimit = 2000;
export const youtubeProfileImageByteLimit = 2000;
const boundedPublicText = (maximum: number) =>
  Schema.String.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(maximum),
    Schema.makeFilter(
      (value) =>
        new TextEncoder().encode(value).byteLength <= maximum &&
        value
          .split("")
          .every(
            (character) =>
              character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127,
          ),
    ),
  );
export const YoutubeChannelTitleSchema = boundedPublicText(
  youtubeChannelTitleByteLimit,
);
export const YoutubeProfileImageSchema = boundedPublicText(
  youtubeProfileImageByteLimit,
).check(
  Schema.makeFilter((value) => {
    try {
      const url = new URL(value);
      return (
        url.protocol === "https:" &&
        !!url.hostname &&
        !url.username &&
        !url.password
      );
    } catch {
      return false;
    }
  }),
);
const availability = Schema.Literals(["available", "unavailable"]);
/** A title is public metadata; it is not evidence of a YouTube username. */
export const YoutubeBroadcasterInfoResultSchema = Schema.Struct({
  broadcastUserId: YoutubeModerationIdentitySchema,
  channel_title: YoutubeChannelTitleSchema,
  username_status: Schema.Literal("unavailable"),
  broadcastUsername: Schema.optional(Schema.Never),
  profile_image_status: availability,
  broadcastUserProfileImage: Schema.optional(YoutubeProfileImageSchema),
  broadcast_status: availability,
  broadcastId: Schema.optional(YoutubeModerationIdentitySchema),
}).check(
  Schema.makeFilter(
    (value) =>
      (value.profile_image_status === "available") ===
        (value.broadcastUserProfileImage !== undefined) &&
      (value.broadcast_status === "available") ===
        (value.broadcastId !== undefined),
  ),
);
export type YoutubeBroadcasterInfoResult = Omit<
  typeof YoutubeBroadcasterInfoResultSchema.Type,
  "broadcastUsername"
>;
/** Caller supplies only an established same-account binding, never an unconfirmed selection. */
export type YoutubeBroadcasterBinding =
  | { status: "unavailable" }
  | { status: "available"; accountId: string; broadcastId: string };
export const youtubeBroadcasterInfoExample = {
  broadcastUserId: "UC-example-channel",
  channel_title: "Example channel",
  username_status: "unavailable",
  profile_image_status: "available",
  broadcastUserProfileImage: "https://example.com/channel.webp",
  broadcast_status: "available",
  broadcastId: "example-broadcast",
} satisfies YoutubeBroadcasterInfoResult;
export const youtubeBroadcasterInfoResultCapacity = {
  ...youtubeBroadcasterInfoExample,
  broadcastUserId: "\u0000".repeat(512),
  channel_title: "\u0000".repeat(youtubeChannelTitleByteLimit),
  broadcastUserProfileImage: "\u0000".repeat(youtubeProfileImageByteLimit),
  broadcastId: "\u0000".repeat(512),
};
