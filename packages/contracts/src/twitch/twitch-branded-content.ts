import * as Schema from "effect/Schema";
import type { AutomationPlatformOperation } from "../automation/automation-platform";
const common = {
  kind: Schema.Literal("twitch-branded-content"),
  account_id: Schema.String.check(Schema.isPattern(/^[1-9][0-9]{0,99}$/)),
  desired: Schema.Boolean,
};
export const TwitchBrandedContentPlanSchema = Schema.Union([
  Schema.Struct({
    ...common,
    selection: Schema.Literal("explicit"),
    initial: Schema.optional(Schema.Never),
  }),
  Schema.Struct({
    ...common,
    selection: Schema.Literal("toggle"),
    initial: Schema.Boolean,
  }).check(
    Schema.makeFilter(
      (plan) =>
        plan.initial !== plan.desired ||
        "A branded-content toggle must invert its captured state.",
    ),
  ),
]);
export type TwitchBrandedContentPlan =
  typeof TwitchBrandedContentPlanSchema.Type;
export type TwitchBrandedContentOperation = Extract<
  AutomationPlatformOperation,
  { type: "branded-content" }
>;
export const isTwitchBrandedContentOperation = (
  operation: AutomationPlatformOperation,
): operation is TwitchBrandedContentOperation =>
  operation.type === "branded-content";
export const TwitchBrandedContentResultSchema = Schema.Struct({
  success: Schema.Literal(true),
});
export const twitchBrandedContentResultCapacity = { success: false };
export const twitchBrandedContentExample = { success: true } as const;
