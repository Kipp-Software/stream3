import * as Schema from "effect/Schema";
import type { AutomationPlatformOperation } from "../automation/automation-platform";
export type TwitchFollowAgeOperation = Extract<
  AutomationPlatformOperation,
  { type: "follow-age-get" }
>;
const text = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const count = (maximum = Number.MAX_SAFE_INTEGER) =>
  Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 0, maximum }),
  );
const fields = {
  isFollowing: Schema.Literal(true),
  "followAge.years": count(),
  "followAge.months": count(11),
  "followAge.days": count(31),
  "followAge.hours": count(23),
  "followAge.minutes": count(59),
  "followAge.seconds": count(59),
  followAgeDays: text(32),
  followAgeMinutes: text(32),
  followAgeSeconds: text(32),
  followAgeLong: text(240),
  followAgeShort: text(120),
  followDate: text(100),
  followUser: text(200).check(Schema.isMinLength(1)),
  followUserName: text(100).check(Schema.isMinLength(1)),
  followUserId: text(100).check(Schema.isMinLength(1)),
};
export const TwitchFollowAgeResultSchema = Schema.Union([
  Schema.Struct({ isFollowing: Schema.Literal(false) }),
  Schema.Struct(fields),
]);
export type TwitchFollowAgeResult = typeof TwitchFollowAgeResultSchema.Type;
export const twitchFollowAgeResultFields = Object.keys(fields);
export const twitchFollowAgeResultCapacity = {
  isFollowing: false,
  "followAge.years": Number.MAX_SAFE_INTEGER,
  "followAge.months": 11,
  "followAge.days": 31,
  "followAge.hours": 23,
  "followAge.minutes": 59,
  "followAge.seconds": 59,
  followAgeDays: "\u0000".repeat(32),
  followAgeMinutes: "\u0000".repeat(32),
  followAgeSeconds: "\u0000".repeat(32),
  followAgeLong: "\u0000".repeat(240),
  followAgeShort: "\u0000".repeat(120),
  followDate: "\u0000".repeat(100),
  followUser: "\u0000".repeat(200),
  followUserName: "\u0000".repeat(100),
  followUserId: "\u0000".repeat(100),
};
export const twitchFollowAgeExample = {
  isFollowing: true,
  "followAge.years": 1,
  "followAge.months": 0,
  "followAge.days": 0,
  "followAge.hours": 0,
  "followAge.minutes": 0,
  "followAge.seconds": 0,
  followAgeDays: "365",
  followAgeMinutes: "525,600",
  followAgeSeconds: "31,536,000",
  followAgeLong: "1 year, 0 months, 0 days, 0 hours, 0 minutes, 0 seconds",
  followAgeShort: "1y, 0m, 0d, 0h, 0m, 0s",
  followDate: "Thursday, 23 October 2025",
  followUser: "Alex",
  followUserName: "alex",
  followUserId: "456",
};
