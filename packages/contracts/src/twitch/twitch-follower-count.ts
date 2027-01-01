import * as Schema from "effect/Schema";
export const TwitchFollowerCountResultSchema = Schema.Struct({
  followerCount: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
  ),
});
export type TwitchFollowerCountResult =
  typeof TwitchFollowerCountResultSchema.Type;
export const twitchFollowerCountResultFields = Object.keys(
  TwitchFollowerCountResultSchema.fields,
);
export const twitchFollowerCountResultCapacity = {
  followerCount: Number.MAX_SAFE_INTEGER,
};
export const twitchFollowerCountExample = { followerCount: 125 };
