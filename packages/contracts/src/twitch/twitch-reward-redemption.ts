import * as Schema from "effect/Schema";
import type { AutomationPlatformOperation } from "../automation/automation-platform";
const id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512));
export const TwitchRewardRedemptionStatusSchema = Schema.Literals([
  "fulfilled",
  "canceled",
]);
export const TwitchRewardRedemptionPlanSchema = Schema.Struct({
  kind: Schema.Literal("twitch-reward-redemption"),
  account_id: Schema.String.check(Schema.isPattern(/^[1-9][0-9]{0,99}$/)),
  reward_id: id,
  redemption_id: id,
  status: TwitchRewardRedemptionStatusSchema,
});
export type TwitchRewardRedemptionPlan =
  typeof TwitchRewardRedemptionPlanSchema.Type;
export type TwitchRewardRedemptionOperation = Extract<
  AutomationPlatformOperation,
  { type: "reward-redemption" }
> & { provider: "twitch" };
export const isTwitchRewardRedemptionOperation = (
  op: AutomationPlatformOperation,
): op is TwitchRewardRedemptionOperation =>
  op.type === "reward-redemption" && op.provider === "twitch";
export const TwitchRewardRedemptionResultSchema = Schema.Union([
  Schema.Struct({
    redemption_id: id,
    reward_id: id,
    status: TwitchRewardRedemptionStatusSchema,
    acknowledged: Schema.Literal(true),
    details_available: Schema.Literal(true),
  }),
  Schema.Struct({
    acknowledged: Schema.Literal(true),
    details_available: Schema.Literal(false),
  }),
]);
export type TwitchRewardRedemptionResult =
  typeof TwitchRewardRedemptionResultSchema.Type;
export const twitchRewardRedemptionResultFields = [
  "redemption_id",
  "reward_id",
  "status",
  "acknowledged",
  "details_available",
] as const;
export const twitchRewardRedemptionResultCapacity = {
  redemption_id: "\u0000".repeat(512),
  reward_id: "\u0000".repeat(512),
  status: "fulfilled",
  acknowledged: false,
  details_available: false,
};
export const twitchRewardRedemptionExample = (
  status: typeof TwitchRewardRedemptionStatusSchema.Type,
) =>
  ({
    redemption_id: "redemption-example",
    reward_id: "reward-example",
    status,
    acknowledged: true,
    details_available: true,
  }) as const;
