import * as Schema from "effect/Schema";
import type { AutomationPlatformOperation } from "../automation/automation-platform";
export type TwitchClearChatOperation = Extract<
  AutomationPlatformOperation,
  { type: "chat-clear" }
>;
export const isTwitchClearChatOperation = (
  op: AutomationPlatformOperation,
): op is TwitchClearChatOperation => op.type === "chat-clear";
const account = Schema.String.check(Schema.isPattern(/^[1-9][0-9]{0,99}$/));
export const TwitchClearChatPlanSchema = Schema.Struct({
  kind: Schema.Literal("twitch-clear-chat"),
  account_id: account,
  moderator_id: account,
}).check(
  Schema.makeFilter(
    (plan) =>
      plan.account_id === plan.moderator_id ||
      "Clear chat uses the connected broadcaster account.",
  ),
);
export type TwitchClearChatPlan = typeof TwitchClearChatPlanSchema.Type;
export const TwitchClearChatResultSchema = Schema.Struct({
  clearSuccess: Schema.Literal(true),
});
export const twitchClearChatResultCapacity = { clearSuccess: false };
export const twitchClearChatExample = { clearSuccess: true } as const;
