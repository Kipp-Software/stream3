import * as Schema from "effect/Schema";
import type { AutomationPlatformOperation } from "../automation/automation-platform";
import { parseWholeDecimal } from "../infrastructure/whole-decimal";
export const TwitchRewardCostOperatorSchema = Schema.Literals([
  "set",
  "add",
  "subtract",
  "multiply",
  "divide",
]);
export type TwitchRewardCostOperator =
  typeof TwitchRewardCostOperatorSchema.Type;
const safe = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({
    minimum: Number.MIN_SAFE_INTEGER,
    maximum: Number.MAX_SAFE_INTEGER,
  }),
);
const positive = safe.check(Schema.isGreaterThanOrEqualTo(1));
const reference = /^\{\{\s*[\w.]+\s*\}\}$/;
export const twitchRewardCostSchema = (draft: boolean) =>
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
                "Enter a whole-number cost or a single template.",
            ),
          ]),
    ),
  ]);
export function resolveTwitchRewardCost(
  value: number | string,
  operator: TwitchRewardCostOperator,
): number {
  const operand = parseWholeDecimal(value, "Cost");
  if (operator === "set" && operand < 1)
    throw new Error("Set cost must be a positive safe integer.");
  if (operator === "divide" && operand === 0)
    throw new Error("Cost cannot be divided by zero.");
  return operand;
}
export function twitchRewardCostError(
  value: number | string,
  operator: TwitchRewardCostOperator,
): string | undefined {
  if (typeof value === "string" && reference.test(value)) return undefined;
  try {
    resolveTwitchRewardCost(value, operator);
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : "Invalid reward cost.";
  }
}
export function calculateTwitchRewardCost(
  initial: number,
  operand: number,
  operator: Exclude<TwitchRewardCostOperator, "set">,
): number {
  const current = BigInt(resolveTwitchRewardCost(initial, "set"));
  const value = BigInt(resolveTwitchRewardCost(operand, operator));
  let result: bigint;
  switch (operator) {
    case "add":
      result = current + value;
      break;
    case "subtract":
      result = current - value;
      break;
    case "multiply":
      result = current * value;
      break;
    case "divide":
      if (current % value !== 0n)
        throw new Error("Cost division must produce a whole number.");
      result = current / value;
      break;
  }
  if (result < 1n || result > BigInt(Number.MAX_SAFE_INTEGER))
    throw new Error("The resulting cost must be a positive safe integer.");
  return Number(result);
}
const common = {
  kind: Schema.Literal("twitch-reward-cost"),
  account_id: Schema.String.check(Schema.isPattern(/^[1-9][0-9]{0,99}$/)),
  reward_id: Schema.String.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(512),
  ),
  desired: positive,
};
export const TwitchRewardCostPlanSchema = Schema.Union([
  Schema.Struct({ ...common, operator: Schema.Literal("set") }),
  Schema.Struct({
    ...common,
    operator: Schema.Literals(["add", "subtract", "multiply", "divide"]),
    initial_cost: positive,
    operand: safe,
  }).check(
    Schema.makeFilter((plan) => {
      try {
        return (
          calculateTwitchRewardCost(
            plan.initial_cost,
            plan.operand,
            plan.operator,
          ) === plan.desired ||
          "Prepared cost must match its captured calculation."
        );
      } catch {
        return "Prepared cost calculation is invalid.";
      }
    }),
  ),
]);
export type TwitchRewardCostPlan = typeof TwitchRewardCostPlanSchema.Type;
export type TwitchRewardCostOperation = Extract<
  AutomationPlatformOperation,
  { type: "reward-cost" }
>;
export const isTwitchRewardCostOperation = (
  op: AutomationPlatformOperation,
): op is TwitchRewardCostOperation => op.type === "reward-cost";
export const twitchRewardCostResultCapacity = { acknowledged: false };
export const twitchRewardCostExample = { acknowledged: true } as const;
