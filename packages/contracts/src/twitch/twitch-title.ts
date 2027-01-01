import * as Schema from "effect/Schema";
import type { AutomationPlatformOperation } from "../automation/automation-platform";
import { validateLiveCommand } from "../broadcast/live";
export type TwitchTitleOperation = Extract<
  AutomationPlatformOperation,
  { type: "title" }
> & { provider: "twitch" };
export const isTwitchTitleOperation = (
  operation: AutomationPlatformOperation,
): operation is TwitchTitleOperation =>
  operation.type === "title" && operation.provider === "twitch";
export function twitchTitleError(text: string): string | undefined {
  try {
    validateLiveCommand({ provider: "twitch", action: "title", text });
    return undefined;
  } catch {
    return text.trim()
      ? "Use 140 Unicode characters or fewer."
      : "Enter a stream title.";
  }
}
export const TwitchTitlePlanSchema = Schema.Struct({
  kind: Schema.Literal("twitch-title"),
  account_id: Schema.String.check(Schema.isPattern(/^[1-9][0-9]{0,99}$/)),
  title: Schema.String.check(
    Schema.makeFilter(
      (value) =>
        (value === value.trim() && !twitchTitleError(value)) ||
        "Enter a validated, trimmed Twitch title.",
    ),
  ),
});
export type TwitchTitlePlan = typeof TwitchTitlePlanSchema.Type;
export const TwitchTitleResultSchema = Schema.Struct({
  confirmed: Schema.Literal(true),
  titleSuccess: Schema.Literal(true),
});
export const twitchTitleResultCapacity = {
  confirmed: false,
  titleSuccess: false,
};
export const twitchTitleExample = {
  confirmed: true,
  titleSuccess: true,
} as const;
