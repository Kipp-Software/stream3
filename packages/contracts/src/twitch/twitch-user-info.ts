import * as Schema from "effect/Schema";
import type { AutomationPlatformOperation } from "../automation/automation-platform";
import {
  TwitchActivityHistoryStatusSchema,
  TwitchActivityHistoryTimeSchema,
  twitchActivityHistoryFieldsMatch,
} from "./twitch-activity-history";
export type TwitchBroadcasterInfoOperation = Extract<
  AutomationPlatformOperation,
  { type: "broadcaster-info-get"; provider: "twitch" }
>;
export type TwitchUserInfoOperation = Extract<
  AutomationPlatformOperation,
  { type: "user-info-get"; provider: "twitch" }
>;
const text = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const nonempty = (max: number) => text(max).check(Schema.isMinLength(1));
const count = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
export const TwitchUserInfoWireSchema = Schema.Struct({
  id: nonempty(100).check(Schema.isPattern(/^[1-9][0-9]*$/)),
  login: nonempty(100),
  display_name: nonempty(200),
  broadcaster_type: Schema.Literals(["", "affiliate", "partner"]),
  description: text(2000),
  profile_image_url: text(2000),
  offline_image_url: text(2000),
  created_at: nonempty(100),
});
export const TwitchUserInfoGetUsersResponseSchema = Schema.Struct({
  data: Schema.Array(TwitchUserInfoWireSchema).check(Schema.isMaxLength(1)),
});
export const TwitchUserChannelInfoWireSchema = Schema.Struct({
  broadcaster_id: nonempty(100),
  game_id: text(100),
  game_name: text(200),
  title: text(2000),
  tags: Schema.Array(nonempty(100)).check(Schema.isMaxLength(10)),
});
export const TwitchUserChannelInfoResponseSchema = Schema.Struct({
  data: Schema.Array(TwitchUserChannelInfoWireSchema).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(1),
  ),
});
export const TwitchBroadcasterInfoResultSchema = Schema.Struct({
  broadcastUser: nonempty(200),
  broadcastUserId: nonempty(100),
  broadcastUserName: nonempty(100),
  broadcastIsAffiliate: Schema.Boolean,
  broadcastIsPartner: Schema.Boolean,
  broadcastUserType: Schema.Literal("Twitch"),
  broadcasterCreatedAt: nonempty(100),
  broadcasterDescription: text(2000),
  broadcasterOfflineUrl: text(2000),
  broadcasterProfileUrl: text(2000),
});
export type TwitchBroadcasterInfoResult =
  typeof TwitchBroadcasterInfoResultSchema.Type;
const status = Schema.Literals([
  "available",
  "missing-permission",
  "unavailable",
]);
const foundFields = {
  addTargetResult: Schema.Literal(true),
  accountAge: count,
  createdAt: nonempty(100),
  game: text(200),
  gameId: text(100),
  tagCount: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 0, maximum: 10 }),
  ),
  tags: Schema.Array(nonempty(100)).check(Schema.isMaxLength(10)),
  tagsDelimited: text(1009),
  targetChannelTitle: text(2000),
  targetDescription: text(2000),
  targetDescriptionEscaped: text(10000),
  targetIsAffiliate: Schema.Boolean,
  targetIsPartner: Schema.Boolean,
  targetUser: nonempty(200),
  targetUserId: nonempty(100),
  targetUserName: nonempty(100),
  targetUserProfileImageUrl: text(2000),
  targetUserProfileImageUrlEscaped: text(10000),
  targetUserType: Schema.Literals(["", "affiliate", "partner"]),
  moderator_status: status,
  vip_status: status,
  subscription_status: status,
  activity_history_status: Schema.optional(TwitchActivityHistoryStatusSchema),
  targetLastActive: Schema.optional(TwitchActivityHistoryTimeSchema),
  targetPreviousActive: Schema.optional(TwitchActivityHistoryTimeSchema),
  targetIsModerator: Schema.optional(Schema.Boolean),
  targetIsVip: Schema.optional(Schema.Boolean),
  targetIsSubscribed: Schema.optional(Schema.Boolean),
  targetSubscriptionTier: Schema.optional(Schema.Literals([1000, 2000, 3000])),
  tag0: Schema.optional(nonempty(100)),
  tag1: Schema.optional(nonempty(100)),
  tag2: Schema.optional(nonempty(100)),
  tag3: Schema.optional(nonempty(100)),
  tag4: Schema.optional(nonempty(100)),
  tag5: Schema.optional(nonempty(100)),
  tag6: Schema.optional(nonempty(100)),
  tag7: Schema.optional(nonempty(100)),
  tag8: Schema.optional(nonempty(100)),
  tag9: Schema.optional(nonempty(100)),
};
function encodedMatches(raw: string, encoded: string): boolean {
  try {
    return encodeURIComponent(raw) === encoded;
  } catch {
    return false;
  }
}
const found = Schema.Struct(foundFields).check(
  Schema.makeFilter(
    (value) =>
      twitchActivityHistoryFieldsMatch(
        value.activity_history_status,
        value.targetLastActive,
        value.targetPreviousActive,
      ) &&
      value.tagCount === value.tags.length &&
      value.tagsDelimited === value.tags.join(",") &&
      [
        value.tag0,
        value.tag1,
        value.tag2,
        value.tag3,
        value.tag4,
        value.tag5,
        value.tag6,
        value.tag7,
        value.tag8,
        value.tag9,
      ].every((tag, index) => tag === value.tags[index]) &&
      (value.moderator_status === "available") ===
        (value.targetIsModerator !== undefined) &&
      (value.vip_status === "available") ===
        (value.targetIsVip !== undefined) &&
      (value.subscription_status === "available") ===
        (value.targetIsSubscribed !== undefined) &&
      (value.targetIsSubscribed === true) ===
        (value.targetSubscriptionTier !== undefined) &&
      value.targetIsAffiliate === (value.targetUserType === "affiliate") &&
      value.targetIsPartner === (value.targetUserType === "partner") &&
      encodedMatches(value.targetDescription, value.targetDescriptionEscaped) &&
      encodedMatches(
        value.targetUserProfileImageUrl,
        value.targetUserProfileImageUrlEscaped,
      ),
  ),
);
export const TwitchUserInfoResultSchema = Schema.Union([
  found,
  Schema.Struct({
    addTargetResult: Schema.Literal(false),
    ...Object.fromEntries(
      Object.keys(foundFields)
        .filter((key) => key !== "addTargetResult")
        .map((key) => [key, Schema.optional(Schema.Never)]),
    ),
  }),
]);
export type TwitchUserInfoResult = typeof TwitchUserInfoResultSchema.Type;
export const twitchBroadcasterInfoResultFields = Object.keys(
  TwitchBroadcasterInfoResultSchema.fields,
);
export const twitchUserInfoResultFields = Object.keys(foundFields);
export const twitchBroadcasterInfoExample = {
  broadcastUser: "Alex",
  broadcastUserId: "123",
  broadcastUserName: "alex",
  broadcastIsAffiliate: true,
  broadcastIsPartner: false,
  broadcastUserType: "Twitch",
  broadcasterCreatedAt: "2020-01-01T00:00:00Z",
  broadcasterDescription: "Creative streams",
  broadcasterOfflineUrl: "",
  broadcasterProfileUrl: "https://example.com/profile.png",
} satisfies TwitchBroadcasterInfoResult;
export const twitchUserInfoExample = {
  addTargetResult: true,
  accountAge: 86400,
  createdAt: "2020-01-01T00:00:00Z",
  game: "Just Chatting",
  gameId: "509658",
  tagCount: 2,
  tags: ["English", "Creative"],
  tagsDelimited: "English,Creative",
  tag0: "English",
  tag1: "Creative",
  targetChannelTitle: "Creating together",
  targetDescription: "Creative streams",
  targetDescriptionEscaped: "Creative%20streams",
  targetIsAffiliate: true,
  targetIsPartner: false,
  targetUser: "Viewer",
  targetUserId: "456",
  targetUserName: "viewer",
  targetUserProfileImageUrl: "https://example.com/viewer.png",
  targetUserProfileImageUrlEscaped: "https%3A%2F%2Fexample.com%2Fviewer.png",
  targetUserType: "affiliate",
  moderator_status: "available",
  vip_status: "available",
  subscription_status: "available",
  targetIsModerator: false,
  targetIsVip: false,
  targetIsSubscribed: true,
  targetSubscriptionTier: 1000,
  activity_history_status: "available",
  targetLastActive: "2026-10-25T12:00:00.000Z",
  targetPreviousActive: "2026-10-25T11:59:00.000Z",
} satisfies TwitchUserInfoResult;
// Deliberately reserve escaped scalar maxima and all ten indexed tag aliases.
export const twitchBroadcasterInfoResultCapacity = Object.fromEntries(
  twitchBroadcasterInfoResultFields.map((key) => [
    key,
    "\u0000".repeat(
      key.includes("Description") || key.includes("Url") ? 2000 : 200,
    ),
  ]),
);
export const twitchUserInfoResultCapacity = {
  ...Object.fromEntries(
    twitchUserInfoResultFields
      .filter((key) => key !== "tags")
      .map((key) => [
        key,
        "\u0000".repeat(
          key.endsWith("Escaped")
            ? 10000
            : key.includes("Description") ||
                key.includes("Url") ||
                key === "targetChannelTitle"
              ? 2000
              : key === "tagsDelimited"
                ? 1009
                : 200,
        ),
      ]),
  ),
  tags: Array.from({ length: 10 }, () => "\u0000".repeat(100)),
};
