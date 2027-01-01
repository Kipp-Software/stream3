import * as Schema from "effect/Schema";
import type { AutomationPlatformOperation } from "../automation/automation-platform";
const common = {
  kind: Schema.Literal("twitch-reward-state"),
  action: Schema.Literals(["enabled", "paused"]),
  account_id: Schema.String.check(Schema.isPattern(/^[1-9][0-9]{0,99}$/)),
  reward_id: Schema.String.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(512),
  ),
  desired: Schema.Boolean,
};
export const TwitchRewardStatePlanSchema = Schema.Union([
  Schema.Struct({ ...common, selection: Schema.Literal("explicit") }),
  Schema.Struct({
    ...common,
    selection: Schema.Literal("toggle"),
    initial: Schema.Boolean,
  }).check(
    Schema.makeFilter(
      (plan) =>
        plan.desired !== plan.initial ||
        "A reward toggle must invert its captured state.",
    ),
  ),
]);
export type TwitchRewardStatePlan = typeof TwitchRewardStatePlanSchema.Type;
export type TwitchRewardStateOperation = Extract<
  AutomationPlatformOperation,
  { type: "reward-enabled" | "reward-paused" }
>;
export const isTwitchRewardStateOperation = (
  operation: AutomationPlatformOperation,
): operation is TwitchRewardStateOperation =>
  operation.type === "reward-enabled" || operation.type === "reward-paused";
export const TwitchRewardStateResultSchema = Schema.Struct({
  acknowledged: Schema.Literal(true),
});
export const twitchRewardStateResultCapacity = { acknowledged: false };
export const twitchRewardStateExample = { acknowledged: true } as const;
