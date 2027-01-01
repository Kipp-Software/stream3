import * as Schema from "effect/Schema";
import type { AutomationPlatformOperation } from "../automation/automation-platform";
export const TwitchRewardHexColorSchema = Schema.String.check(
  Schema.isPattern(/^#[0-9a-fA-F]{6}$/),
);
export function resolveTwitchRewardColor(value: string): string {
  if (!/^#[0-9a-fA-F]{6}$/.test(value))
    throw new Error("Color must resolve to #RRGGBB.");
  return value;
}
export const twitchRewardColorSchema = (draft: boolean) =>
  Schema.Union([
    Schema.Struct({
      type: Schema.Literal("hex"),
      value: Schema.String.check(
        Schema.isMaxLength(2000),
        ...(draft
          ? []
          : [
              Schema.makeFilter(
                (value: string) =>
                  value.includes("{{") ||
                  /^#[0-9a-fA-F]{6}$/.test(value) ||
                  "Enter #RRGGBB or a color template.",
              ),
            ]),
      ),
    }),
    Schema.Struct({ type: Schema.Literal("random") }),
  ]);
export const TwitchRewardColorPlanSchema = Schema.Struct({
  kind: Schema.Literal("twitch-reward-color"),
  account_id: Schema.String.check(Schema.isPattern(/^[1-9][0-9]{0,99}$/)),
  reward_id: Schema.String.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(512),
  ),
  selection: Schema.Literals(["hex", "random"]),
  color: TwitchRewardHexColorSchema,
});
export type TwitchRewardColorPlan = typeof TwitchRewardColorPlanSchema.Type;
export type TwitchRewardColorOperation = Extract<
  AutomationPlatformOperation,
  { type: "reward-color" }
>;
export const isTwitchRewardColorOperation = (
  op: AutomationPlatformOperation,
): op is TwitchRewardColorOperation => op.type === "reward-color";
export const twitchRewardColorResultCapacity = { acknowledged: false };
export const twitchRewardColorExample = { acknowledged: true } as const;
