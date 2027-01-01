import * as Schema from "effect/Schema";
import type { AutomationPlatformOperation } from "../automation/automation-platform";
const id = Schema.String.check(Schema.isPattern(/^[1-9][0-9]{0,99}$/));
export const TwitchRaidPlanSchema = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("twitch-raid"),
    action: Schema.Literal("start"),
    account_id: id,
    target_id: id,
    target_login: Schema.String.check(Schema.isPattern(/^[a-z0-9_]{1,25}$/)),
  }).check(
    Schema.makeFilter(
      (plan) =>
        plan.account_id !== plan.target_id ||
        "A raid must target another channel.",
    ),
  ),
  Schema.Struct({
    kind: Schema.Literal("twitch-raid"),
    action: Schema.Literal("cancel"),
    account_id: id,
  }),
]);
export type TwitchRaidPlan = typeof TwitchRaidPlanSchema.Type;
export type TwitchRaidOperation = Extract<
  AutomationPlatformOperation,
  { type: "raid-start" | "raid-cancel" }
>;
export const isTwitchRaidOperation = (
  operation: AutomationPlatformOperation,
): operation is TwitchRaidOperation =>
  operation.type === "raid-start" || operation.type === "raid-cancel";
export const TwitchRaidStartResultSchema = Schema.Struct({
  startRaidSuccess: Schema.Literal(true),
});
export const TwitchRaidCancelResultSchema = Schema.Struct({
  acknowledged: Schema.Literal(true),
});
export const TwitchRaidResultSchema = Schema.Union([
  TwitchRaidStartResultSchema,
  TwitchRaidCancelResultSchema,
]);
export type TwitchRaidResult = typeof TwitchRaidResultSchema.Type;
export function twitchRaidResult(
  action: TwitchRaidPlan["action"],
): TwitchRaidResult {
  return action === "start"
    ? { startRaidSuccess: true }
    : { acknowledged: true };
}
export function twitchRaidResultCapacity(
  operation: TwitchRaidOperation,
): Record<string, boolean> {
  return operation.type === "raid-start"
    ? { startRaidSuccess: false }
    : { acknowledged: false };
}
export const twitchRaidExample = (operation: TwitchRaidOperation) =>
  twitchRaidResult(operation.type === "raid-start" ? "start" : "cancel");
