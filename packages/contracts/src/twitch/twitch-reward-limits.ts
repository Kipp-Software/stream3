import { parseWholeDecimal } from "../infrastructure/whole-decimal";
import * as Schema from "effect/Schema";
import type { AutomationPlatformOperation } from "../automation/automation-platform";
const safe = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({
    minimum: Number.MIN_SAFE_INTEGER,
    maximum: Number.MAX_SAFE_INTEGER,
  }),
);
const nonnegative = safe.check(Schema.isGreaterThanOrEqualTo(0));
const reference = /^\{\{\s*[\w.]+\s*\}\}$/;
export const twitchRewardRedeemsSchema = (draft: boolean) =>
  Schema.Union([
    draft ? Schema.Number : safe,
    Schema.String.check(
      Schema.isMaxLength(2000),
      ...(draft
        ? []
        : [
            Schema.makeFilter(
              (value: string) =>
                reference.test(value) ||
                "Enter a whole-number limit or a single template.",
            ),
          ]),
    ),
  ]);
export function resolveTwitchRewardRedeems(
  value: number | string,
  mode: "set" | "add",
): number {
  const integer = parseWholeDecimal(value, "Redeems");
  if (mode === "set" && integer < 0)
    throw new Error("Set redeems must be a nonnegative safe integer.");
  return integer;
}
export function twitchRewardRedeemsError(
  value: number | string,
  mode: "set" | "add",
): string | undefined {
  if (typeof value === "string" && reference.test(value)) return undefined;
  try {
    resolveTwitchRewardRedeems(value, mode);
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : "Invalid redemption limit.";
  }
}
export function twitchRewardLimitSum(initial: number, delta: number): number {
  const result =
    BigInt(resolveTwitchRewardRedeems(initial, "set")) +
    BigInt(resolveTwitchRewardRedeems(delta, "add"));
  if (result < 0n || result > BigInt(Number.MAX_SAFE_INTEGER))
    throw new Error(
      "The resulting redemption limit must be a nonnegative safe integer.",
    );
  return Number(result);
}
const common = {
  kind: Schema.Literal("twitch-reward-limit"),
  action: Schema.Literals(["stream", "user"]),
  account_id: Schema.String.check(Schema.isPattern(/^[1-9][0-9]{0,99}$/)),
  reward_id: Schema.String.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(512),
  ),
  desired: nonnegative,
};
export const TwitchRewardLimitPlanSchema = Schema.Union([
  Schema.Struct({ ...common, mode: Schema.Literal("set") }),
  Schema.Struct({
    ...common,
    mode: Schema.Literal("add"),
    initial_enabled: Schema.Boolean,
    initial_value: nonnegative,
    delta: safe,
  }).check(
    Schema.makeFilter((plan) => {
      if (plan.initial_enabled && plan.initial_value === 0)
        return "An enabled reward limit must be positive.";
      try {
        return (
          twitchRewardLimitSum(plan.initial_value, plan.delta) ===
            plan.desired || "The prepared sum must match its captured values."
        );
      } catch {
        return "The resulting redemption limit is outside the supported range.";
      }
    }),
  ),
]);
export type TwitchRewardLimitPlan = typeof TwitchRewardLimitPlanSchema.Type;
export type TwitchRewardLimitOperation = Extract<
  AutomationPlatformOperation,
  { type: "reward-max-per-stream" | "reward-max-per-user-per-stream" }
>;
export const isTwitchRewardLimitOperation = (
  op: AutomationPlatformOperation,
): op is TwitchRewardLimitOperation =>
  op.type === "reward-max-per-stream" ||
  op.type === "reward-max-per-user-per-stream";
export const twitchRewardLimitResultCapacity = { acknowledged: false };
export const twitchRewardLimitExample = { acknowledged: true } as const;
