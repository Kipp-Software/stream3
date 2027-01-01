import * as Schema from "effect/Schema";
import type { AutomationPlatformOperation } from "../automation/automation-platform";
import {
  RewardBatchResultSchema,
  rewardBatchResultCapacity,
  rewardBatchExample,
} from "./reward-batch";
const rewardId = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(512),
);
const flags = {
  enabled: Schema.optional(Schema.Boolean),
  paused: Schema.optional(Schema.Boolean),
};
export function twitchRewardConfiguredSchema(draft: boolean) {
  return Schema.Array(
    Schema.Struct({
      rewardId: draft ? Schema.String.check(Schema.isMaxLength(512)) : rewardId,
      ...flags,
    }).check(
      Schema.makeFilter(
        (row) =>
          draft ||
          row.enabled !== undefined ||
          row.paused !== undefined ||
          "Choose enabled or paused state for this reward.",
      ),
    ),
  ).check(
    Schema.isMaxLength(50),
    Schema.makeFilter(
      (rows) =>
        draft ||
        new Set(rows.map((row) => row.rewardId)).size === rows.length ||
        "Configured reward IDs must be unique.",
    ),
  );
}
export const TwitchRewardConfigureTargetSchema = Schema.Struct({
  reward_id: rewardId,
  ...flags,
}).check(
  Schema.makeFilter(
    (row) =>
      row.enabled !== undefined ||
      row.paused !== undefined ||
      "A prepared reward must change at least one state.",
  ),
);
export const TwitchRewardConfigurePlanSchema = Schema.Struct({
  kind: Schema.Literal("twitch-reward-configure"),
  account_id: Schema.String.check(Schema.isPattern(/^[1-9][0-9]{0,99}$/)),
  disable_unconfigured: Schema.Boolean,
  targets: Schema.Array(TwitchRewardConfigureTargetSchema).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(50),
    Schema.makeFilter(
      (targets) =>
        targets.every(
          (row, index) =>
            index === 0 || targets[index - 1].reward_id < row.reward_id,
        ) || "Prepared reward targets must be unique and sorted by ID.",
    ),
  ),
});
export type TwitchRewardConfigurePlan =
  typeof TwitchRewardConfigurePlanSchema.Type;
export type TwitchRewardConfigureOperation = Extract<
  AutomationPlatformOperation,
  { type: "reward-configure"; provider: "twitch" }
>;
export const isTwitchRewardConfigureOperation = (
  op: AutomationPlatformOperation,
): op is TwitchRewardConfigureOperation =>
  op.type === "reward-configure" && op.provider === "twitch";
export const TwitchRewardConfigureResultSchema = RewardBatchResultSchema;
export type TwitchRewardConfigureResult =
  typeof TwitchRewardConfigureResultSchema.Type;
export const twitchRewardConfigureResultCapacity = rewardBatchResultCapacity;
export const twitchRewardConfigureExample = rewardBatchExample;
