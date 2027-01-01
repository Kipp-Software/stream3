import * as Schema from "effect/Schema";
import { KickRewardIdSchema } from "../kick/kick-rewards";
import type { AutomationPlatformOperation } from "../automation/automation-platform";
export const counterRewardIdSchema = (draft: boolean) =>
  Schema.String.check(
    Schema.isMaxLength(2000),
    Schema.makeFilter(
      (value) =>
        draft ||
        value.includes("{{") ||
        (value.length >= 1 && value.length <= 512) ||
        "Enter a reward ID up to 512 characters or a template.",
    ),
  );
const planFields = {
  account_id: Schema.String.check(Schema.isPattern(/^[1-9][0-9]{0,99}$/)),
  reward_id: Schema.String.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(512),
  ),
  counter_id: Schema.String.check(Schema.isUUID()),
  dimension: Schema.Literals(["total", "users"]),
  epoch: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
  ),
};
export const RewardCounterResetPlanSchema = Schema.Union([
  Schema.Struct({
    ...planFields,
    kind: Schema.Literal("twitch-power-up-counter-reset"),
  }),
  Schema.Struct({
    ...planFields,
    kind: Schema.Literal("twitch-reward-counter-reset"),
  }),
  Schema.Struct({
    ...planFields,
    kind: Schema.Literal("kick-reward-counter-reset"),
    reward_id: KickRewardIdSchema,
  }),
]);
export type RewardCounterResetPlan = typeof RewardCounterResetPlanSchema.Type;
export type RewardCounterResetOperation = Extract<
  AutomationPlatformOperation,
  {
    type:
      | "reward-counter-reset"
      | "reward-user-counters-reset"
      | "power-up-counter-reset"
      | "power-up-user-counters-reset";
  }
>;
export const rewardCounterPlanProvider = (plan: RewardCounterResetPlan) =>
  plan.kind === "twitch-power-up-counter-reset"
    ? "twitch-power-up"
    : plan.kind === "kick-reward-counter-reset"
      ? ("kick" as const)
      : ("twitch" as const);
export const isRewardCounterResetOperation = (
  operation: AutomationPlatformOperation,
): operation is RewardCounterResetOperation =>
  operation.type === "power-up-counter-reset" ||
  operation.type === "power-up-user-counters-reset" ||
  operation.type === "reward-counter-reset" ||
  operation.type === "reward-user-counters-reset";
export const RewardCounterResetResultSchema = Schema.Struct({
  reset: Schema.Literal(true),
});
export const rewardCounterResetResultCapacity = { reset: false };
export const rewardCounterResetExample = { reset: true } as const;
