import * as Schema from "effect/Schema";
import { KickUserIdSchema, normalizeKickLogin } from "./kick-ban";
import type { AutomationPlatformOperation } from "../automation/automation-platform";
export type KickBroadcasterInfoOperation = Extract<
  AutomationPlatformOperation,
  { type: "broadcaster-info-get"; provider: "kick" }
>;
export type KickUserInfoOperation = Extract<
  AutomationPlatformOperation,
  { type: "user-info-get"; provider: "kick" }
>;
const text = (maximum: number) =>
  Schema.String.check(Schema.isMaxLength(maximum));
const name = text(200).check(Schema.isMinLength(1));
const login = text(50).check(
  Schema.makeFilter((value) => normalizeKickLogin(value) === value),
);
export const KickBroadcasterInfoResultSchema = Schema.Struct({
  broadcastUser: name,
  broadcastUserId: KickUserIdSchema,
  broadcastUserName: login,
  broadcastUserType: Schema.Literal("Kick"),
  broadcasterProfileUrl: text(2000),
});
function encodedMatches(raw: string, encoded: string): boolean {
  try {
    return encodeURIComponent(raw) === encoded;
  } catch {
    return false;
  }
}
export const KickUserInfoResultSchema = Schema.Struct({
  targetGameStatus: Schema.Literals(["available", "unavailable"]),
  targetGame: Schema.optional(text(200)),
  targetGameId: Schema.optional(KickUserIdSchema),
  targetDescription: text(2000),
  targetDescriptionEscaped: text(10000),
  targetUser: name,
  targetUserId: KickUserIdSchema,
  targetUserName: login,
  targetUserProfileImageUrl: text(2000),
  targetUserProfileImageUrlEscaped: text(10000),
  user_type_status: Schema.Literal("unavailable"),
  targetUserType: Schema.optional(Schema.Never),
}).check(
  Schema.makeFilter(
    (value) =>
      (value.targetGameStatus === "available"
        ? value.targetGame !== undefined && value.targetGameId !== undefined
        : value.targetGame === undefined && value.targetGameId === undefined) &&
      encodedMatches(value.targetDescription, value.targetDescriptionEscaped) &&
      encodedMatches(
        value.targetUserProfileImageUrl,
        value.targetUserProfileImageUrlEscaped,
      ),
  ),
);
export const kickBroadcasterInfoExample = {
  broadcastUser: "Owner",
  broadcastUserId: "123",
  broadcastUserName: "owner",
  broadcastUserType: "Kick",
  broadcasterProfileUrl: "https://example.com/owner.webp",
} satisfies typeof KickBroadcasterInfoResultSchema.Type;
export const kickUserInfoExample = {
  targetGameStatus: "available",
  targetGame: "Just Chatting",
  targetGameId: "100",
  targetDescription: "Creative streams",
  targetDescriptionEscaped: "Creative%20streams",
  targetUser: "Viewer",
  targetUserId: "456",
  targetUserName: "viewer",
  targetUserProfileImageUrl: "https://example.com/viewer.webp",
  targetUserProfileImageUrlEscaped: "https%3A%2F%2Fexample.com%2Fviewer.webp",
  user_type_status: "unavailable",
} satisfies typeof KickUserInfoResultSchema.Type;
export const kickBroadcasterInfoResultCapacity = {
  ...kickBroadcasterInfoExample,
  broadcastUser: "\u0000".repeat(200),
  broadcastUserId: "9".repeat(16),
  broadcastUserName: "\u0000".repeat(50),
  broadcasterProfileUrl: "\u0000".repeat(2000),
};
// Reserve the shared runtime text bound; an encoded value above it fails explicitly.
export const kickUserInfoResultCapacity = {
  ...kickUserInfoExample,
  targetGame: "\u0000".repeat(200),
  targetGameId: "9".repeat(16),
  targetDescription: "\u0000".repeat(2000),
  targetDescriptionEscaped: "\u0000".repeat(10000),
  targetUser: "\u0000".repeat(200),
  targetUserId: "9".repeat(16),
  targetUserName: "\u0000".repeat(50),
  targetUserProfileImageUrl: "\u0000".repeat(2000),
  targetUserProfileImageUrlEscaped: "\u0000".repeat(10000),
};
