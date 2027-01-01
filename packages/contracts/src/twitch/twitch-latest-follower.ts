import * as Schema from "effect/Schema";
const text = (max: number) =>
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(max));
const fields = {
  found: Schema.Literal(true),
  "latestFollower.user": text(200),
  "latestFollower.userName": text(100),
  "latestFollower.userId": text(512),
};
export const TwitchLatestFollowerResultSchema = Schema.Union([
  Schema.Struct({ found: Schema.Literal(false) }),
  Schema.Struct(fields),
]);
export type TwitchLatestFollowerResult =
  typeof TwitchLatestFollowerResultSchema.Type;
export const twitchLatestFollowerResultFields = Object.keys(fields);
export const twitchLatestFollowerResultCapacity = {
  found: false,
  "latestFollower.user": "\u0000".repeat(200),
  "latestFollower.userName": "\u0000".repeat(100),
  "latestFollower.userId": "\u0000".repeat(512),
};
export const twitchLatestFollowerExample = {
  found: true,
  "latestFollower.user": "Alex",
  "latestFollower.userName": "alex",
  "latestFollower.userId": "456",
};
