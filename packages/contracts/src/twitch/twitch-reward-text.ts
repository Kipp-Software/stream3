import * as Schema from "effect/Schema";
import type { AutomationPlatformOperation } from "../automation/automation-platform";
const revision = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
);
export const twitchRewardTextResolutionSchema = (draft: boolean) =>
  Schema.Union([
    Schema.Struct({
      mode: Schema.Literal("set"),
      value: Schema.String.check(Schema.isMaxLength(2000)),
    }),
    Schema.Struct({
      mode: Schema.Literal("reset"),
      baselineId: draft
        ? Schema.String.check(Schema.isMaxLength(100))
        : Schema.String.check(Schema.isUUID()),
      revision,
    }),
  ]);
export function resolveTwitchRewardText(
  value: string,
  action: "title" | "prompt",
): string {
  if (action === "title" && (value.length < 1 || value.length > 45))
    throw new Error("Reward title must contain 1–45 characters.");
  if (action === "prompt" && value.length > 200)
    throw new Error("Reward prompt must contain at most 200 characters.");
  return value;
}
export function twitchRewardTextError(
  value: string,
  action: "title" | "prompt",
): string | undefined {
  if (value.includes("{{")) return undefined;
  try {
    resolveTwitchRewardText(value, action);
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : "Invalid reward text.";
  }
}
const common = {
  kind: Schema.Literal("twitch-reward-text"),
  action: Schema.Literals(["title", "prompt"]),
  account_id: Schema.String.check(Schema.isPattern(/^[1-9][0-9]{0,99}$/)),
  reward_id: Schema.String.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(512),
  ),
  value: Schema.String.check(Schema.isMaxLength(200)),
};
export const TwitchRewardTextPlanSchema = Schema.Union([
  Schema.Struct({ ...common, mode: Schema.Literal("set") }),
  Schema.Struct({
    ...common,
    mode: Schema.Literal("reset"),
    baseline_id: Schema.String.check(Schema.isUUID()),
    revision,
  }),
]).check(
  Schema.makeFilter((plan) => {
    try {
      resolveTwitchRewardText(plan.value, plan.action);
      return true;
    } catch {
      return "Prepared reward text is outside the supported length.";
    }
  }),
);
export type TwitchRewardTextPlan = typeof TwitchRewardTextPlanSchema.Type;
export type TwitchRewardTextOperation = Extract<
  AutomationPlatformOperation,
  { type: "reward-title" | "reward-prompt" }
>;
export const isTwitchRewardTextOperation = (
  op: AutomationPlatformOperation,
): op is TwitchRewardTextOperation =>
  op.type === "reward-title" || op.type === "reward-prompt";
export const twitchRewardTextResultCapacity = { acknowledged: false };
export const twitchRewardTextExample = { acknowledged: true } as const;
