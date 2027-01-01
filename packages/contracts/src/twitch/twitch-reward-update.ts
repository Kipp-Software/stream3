import * as Schema from "effect/Schema";
import type {
  AutomationPlatformResult,
  AutomationPlatformOperation,
} from "../automation/automation-platform";
import { TwitchRewardBaselineSettingsSchema } from "./twitch-reward-baselines";
import { twitchRewardTextError } from "./twitch-reward-text";
import {
  calculateTwitchRewardCost,
  twitchRewardCostError,
  twitchRewardCostSchema,
  TwitchRewardCostOperatorSchema,
} from "./twitch-reward-cost";
const safe = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
const positive = safe.check(Schema.isGreaterThanOrEqualTo(1));
const signed = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({
    minimum: Number.MIN_SAFE_INTEGER,
    maximum: Number.MAX_SAFE_INTEGER,
  }),
);
const id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512));
const title = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(45),
);
const prompt = Schema.String.check(Schema.isMaxLength(200));
export const twitchRewardUpdateResolutionSchema = (draft: boolean) =>
  Schema.Union([
    Schema.Struct({
      mode: Schema.Literal("update"),
      title: Schema.String.check(Schema.isMaxLength(2000)),
      prompt: Schema.String.check(Schema.isMaxLength(2000)),
      cost: Schema.Struct({
        operator: TwitchRewardCostOperatorSchema,
        value: twitchRewardCostSchema(draft),
      }),
    }),
    Schema.Struct({
      mode: Schema.Literal("reset"),
      baselineId: draft
        ? Schema.String.check(Schema.isMaxLength(100))
        : Schema.String.check(Schema.isUUID()),
      revision: positive,
    }),
    Schema.Struct({
      mode: Schema.Literal("settings"),
      settings: TwitchRewardBaselineSettingsSchema,
    }).check(
      Schema.makeFilter(
        (value) =>
          value.settings.local === undefined ||
          "Edit local reward policies in Connections.",
      ),
    ),
  ]);
export const TwitchRewardResetSettingsSchema =
  TwitchRewardBaselineSettingsSchema.check(
    Schema.makeFilter(
      (value) =>
        !value.is_global_cooldown_enabled ||
        value.global_cooldown_seconds <= 604800 ||
        "Enabled cooldown must be at most 604800 seconds before resetting all settings.",
    ),
  );
export const TwitchRewardUpdateCostPlanSchema = Schema.Union([
  Schema.Struct({ operator: Schema.Literal("set"), desired: positive }),
  Schema.Struct({
    operator: Schema.Literals(["add", "subtract", "multiply", "divide"]),
    initial_cost: positive,
    operand: signed,
    desired: positive,
  }).check(
    Schema.makeFilter((value) => {
      try {
        return (
          calculateTwitchRewardCost(
            value.initial_cost,
            value.operand,
            value.operator,
          ) === value.desired ||
          "Prepared cost must match its captured calculation."
        );
      } catch {
        return "Prepared cost calculation is invalid.";
      }
    }),
  ),
]);
const common = {
  kind: Schema.Literal("twitch-reward-update"),
  account_id: Schema.String.check(Schema.isPattern(/^[1-9][0-9]{0,99}$/)),
  reward_id: id,
};
export const TwitchRewardUpdatePlanSchema = Schema.Union([
  Schema.Struct({
    ...common,
    mode: Schema.Literal("legacy"),
    title,
    prompt,
    cost: Schema.Number.check(
      Schema.isInt(),
      Schema.isBetween({ minimum: 1, maximum: 1e9 }),
    ),
    enabled: Schema.Boolean,
    paused: Schema.Boolean,
  }),
  Schema.Struct({
    ...common,
    mode: Schema.Literal("update"),
    title,
    prompt,
    cost: TwitchRewardUpdateCostPlanSchema,
  }),
  Schema.Struct({
    ...common,
    mode: Schema.Literal("reset"),
    baseline_id: Schema.String.check(Schema.isUUID()),
    revision: positive,
    settings: TwitchRewardResetSettingsSchema,
  }),
  Schema.Struct({
    ...common,
    mode: Schema.Literal("settings"),
    settings: TwitchRewardResetSettingsSchema,
  }),
]);
export type TwitchRewardUpdatePlan = typeof TwitchRewardUpdatePlanSchema.Type;
export type TwitchRewardUpdateOperation = Extract<
  AutomationPlatformOperation,
  { type: "reward-update" | "reward-update-details" }
> & { provider: "twitch" };
export const isTwitchRewardUpdateOperation = (
  op: AutomationPlatformOperation,
): op is TwitchRewardUpdateOperation =>
  op.provider === "twitch" &&
  (op.type === "reward-update" || op.type === "reward-update-details");
export function twitchRewardUpdateError(
  op: Extract<TwitchRewardUpdateOperation, { type: "reward-update-details" }>,
): string | undefined {
  return op.resolution.mode !== "update"
    ? undefined
    : (twitchRewardTextError(op.resolution.title, "title") ??
        twitchRewardTextError(op.resolution.prompt, "prompt") ??
        twitchRewardCostError(
          op.resolution.cost.value,
          op.resolution.cost.operator,
        ));
}
export const TwitchRewardUpdateResultSchema = Schema.Union([
  Schema.Struct({
    acknowledged: Schema.Literal(true),
    details_available: Schema.Literal(true),
    reward_id: id,
    title: Schema.String.check(Schema.isMaxLength(45)),
    cost: positive,
    enabled: Schema.Boolean,
  }),
  Schema.Struct({
    acknowledged: Schema.Literal(true),
    details_available: Schema.Literal(false),
  }),
]);
export type TwitchRewardUpdateResult =
  typeof TwitchRewardUpdateResultSchema.Type;
export const twitchRewardUpdateResultFields = (
  op: TwitchRewardUpdateOperation,
) =>
  op.type === "reward-update"
    ? [
        "reward_id",
        "title",
        "cost",
        "enabled",
        "acknowledged",
        "details_available",
      ]
    : ["acknowledged"];
export const twitchRewardUpdateResultCapacity = (
  op: TwitchRewardUpdateOperation,
): AutomationPlatformResult =>
  op.type === "reward-update"
    ? {
        reward_id: "\0".repeat(512),
        title: "\0".repeat(45),
        cost: Number.MAX_SAFE_INTEGER,
        enabled: false,
        acknowledged: false,
        details_available: false,
      }
    : { acknowledged: false };
export const twitchRewardUpdateExample = (
  op: TwitchRewardUpdateOperation,
): AutomationPlatformResult =>
  op.type === "reward-update"
    ? {
        reward_id: "reward-example",
        title: "Example reward",
        cost: 500,
        enabled: true,
        acknowledged: true,
        details_available: true,
      }
    : { acknowledged: true };
