import * as Schema from "effect/Schema";
const integer = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
export const TwitchRewardInfoResultSchema = Schema.Struct({
  rewardBackgroundColor: Schema.String.check(
    Schema.isPattern(/^#[0-9a-fA-F]{6}$/),
  ),
  rewardCost: integer.check(Schema.isGreaterThanOrEqualTo(1)),
  rewardEnabled: Schema.Boolean,
  rewardGlobalCooldown: integer,
  rewardId: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
  rewardIsOurs: Schema.Boolean,
  rewardMaxPerStream: integer,
  rewardMaxPerUserPerStream: integer,
  rewardPaused: Schema.Boolean,
  rewardPrompt: Schema.String.check(Schema.isMaxLength(200)),
  rewardSkipRequestQueue: Schema.Boolean,
  rewardTitle: Schema.String.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(45),
  ),
});
export type TwitchRewardInfoResult = typeof TwitchRewardInfoResultSchema.Type;
export const twitchRewardInfoResultFields = Object.keys(
  TwitchRewardInfoResultSchema.fields,
);
/** Conservative escaped bytes and field count reserved before either provider read. */
export function twitchRewardInfoResultCapacity(): TwitchRewardInfoResult {
  return {
    rewardBackgroundColor: "#FFFFFF",
    rewardCost: Number.MAX_SAFE_INTEGER,
    rewardEnabled: false,
    rewardGlobalCooldown: Number.MAX_SAFE_INTEGER,
    rewardId: "\u0000".repeat(512),
    rewardIsOurs: false,
    rewardMaxPerStream: Number.MAX_SAFE_INTEGER,
    rewardMaxPerUserPerStream: Number.MAX_SAFE_INTEGER,
    rewardPaused: false,
    rewardPrompt: "\u0000".repeat(200),
    rewardSkipRequestQueue: false,
    rewardTitle: "\u0000".repeat(45),
  };
}
export const twitchRewardInfoExample: TwitchRewardInfoResult = {
  rewardBackgroundColor: "#9146FF",
  rewardCost: 500,
  rewardEnabled: true,
  rewardGlobalCooldown: 60,
  rewardId: "example-reward",
  rewardIsOurs: false,
  rewardMaxPerStream: 5,
  rewardMaxPerUserPerStream: 1,
  rewardPaused: false,
  rewardPrompt: "Choose a song for the next break.",
  rewardSkipRequestQueue: false,
  rewardTitle: "Song request",
};
