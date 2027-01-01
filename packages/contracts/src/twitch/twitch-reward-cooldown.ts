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
export const twitchRewardSecondsSchema = (draft: boolean) =>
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
                "Enter a whole-number cooldown or a single template.",
            ),
          ]),
    ),
  ]);
export function resolveTwitchRewardCooldown(
  value: number | string,
  mode: "set" | "add",
): number {
  const integer = parseWholeDecimal(value, "Seconds");
  if (mode === "set" && (integer < 0 || integer > 604800))
    throw new Error("Set seconds must be a whole number from 0 to 604800.");
  return integer;
}
export function twitchRewardCooldownError(
  value: number | string,
  mode: "set" | "add",
): string | undefined {
  if (typeof value === "string" && reference.test(value)) return undefined;
  try {
    resolveTwitchRewardCooldown(value, mode);
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : "Invalid cooldown.";
  }
}
export function twitchRewardCooldownSum(
  initial: number,
  delta: number,
): number {
  if (!Number.isSafeInteger(initial) || initial < 0)
    throw new Error("Stored cooldown must be a nonnegative safe integer.");
  const result =
    BigInt(parseWholeDecimal(initial, "Seconds")) +
    BigInt(resolveTwitchRewardCooldown(delta, "add"));
  if (result < 0n || result > 604800n)
    throw new Error(
      "The resulting cooldown must be a whole number from 0 to 604800.",
    );
  return Number(result);
}
const common = {
  kind: Schema.Literal("twitch-reward-cooldown"),
  account_id: Schema.String.check(Schema.isPattern(/^[1-9][0-9]{0,99}$/)),
  reward_id: Schema.String.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(512),
  ),
  desired: nonnegative.check(Schema.isLessThanOrEqualTo(604800)),
};
export const TwitchRewardCooldownPlanSchema = Schema.Union([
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
        return "An enabled reward cooldown must be positive.";
      try {
        return (
          twitchRewardCooldownSum(plan.initial_value, plan.delta) ===
            plan.desired || "The prepared sum must match its captured values."
        );
      } catch {
        return "The resulting cooldown is outside the supported range.";
      }
    }),
  ),
]);
export type TwitchRewardCooldownPlan =
  typeof TwitchRewardCooldownPlanSchema.Type;
export type TwitchRewardCooldownOperation = Extract<
  AutomationPlatformOperation,
  { type: "reward-cooldown" }
>;
export const isTwitchRewardCooldownOperation = (
  op: AutomationPlatformOperation,
): op is TwitchRewardCooldownOperation => op.type === "reward-cooldown";
export const twitchRewardCooldownResultCapacity = { acknowledged: false };
export const twitchRewardCooldownExample = { acknowledged: true } as const;

export const TwitchRewardCooldownRequestSchema = Schema.Struct({
  rewardId: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
});
export const TwitchRewardCooldownReadSchema = Schema.Struct({
  accountId: Schema.String.check(Schema.isPattern(/^[1-9][0-9]{0,99}$/)),
  rewardId: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
  enabled: Schema.Boolean,
  configuredSeconds: nonnegative,
  effectiveSeconds: nonnegative,
}).check(
  Schema.makeFilter(
    (value) =>
      ((!value.enabled || value.configuredSeconds > 0) &&
        value.effectiveSeconds ===
          (value.enabled ? value.configuredSeconds : 0)) ||
      "Cooldown response values are inconsistent.",
  ),
);
export type TwitchRewardCooldownRead =
  typeof TwitchRewardCooldownReadSchema.Type;
