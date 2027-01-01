import * as Schema from "effect/Schema";
import type { AutomationStep } from "../automation/automation";
import type {
  AutomationPlatformOperation,
  AutomationPlatformResult,
} from "../automation/automation-platform";
import { chatTextError } from "../broadcast/live";
import { parseWholeDecimal } from "../infrastructure/whole-decimal";
const text = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const id = text(512).check(Schema.isMinLength(1));
const account = text(100).check(Schema.isPattern(/^[1-9][0-9]*$/));
const message = text(2000).check(
  Schema.makeFilter((value) => chatTextError("twitch", value) ?? true),
);
export const twitchAnnouncementColors = [
  "primary",
  "blue",
  "green",
  "orange",
  "purple",
] as const;
export const TwitchAnnouncementColorSchema = Schema.Literals(
  twitchAnnouncementColors,
);
export const TwitchChatSenderSchema = Schema.Literals(["user", "bot"]);
export type TwitchChatSender = typeof TwitchChatSenderSchema.Type;
export const twitchChatOptions = {
  twitchSender: Schema.optional(TwitchChatSenderSchema),
  twitchFallback: Schema.optional(Schema.Boolean),
};
export const TwitchChatOptionsSchema = Schema.Struct(twitchChatOptions);
export type TwitchChatOptions = typeof TwitchChatOptionsSchema.Type;
export function twitchChatOptionsError(
  value: TwitchChatOptions & { provider: string },
): string | undefined {
  if (
    value.provider !== "twitch" &&
    (value.twitchSender !== undefined || value.twitchFallback !== undefined)
  )
    return "Twitch sender options are supported only for Twitch.";
  if (value.twitchFallback && value.twitchSender !== "bot")
    return "Choose the Twitch bot before enabling broadcaster fallback.";
}
export type TwitchChatStep = Extract<AutomationStep, { type: "chat" }> & {
  provider: "twitch";
};
export const isTwitchChatStep = (step: {
  type: string;
  provider?: string;
}): step is TwitchChatStep =>
  step.type === "chat" && step.provider === "twitch";
export function twitchChatStepError(
  step: {
    text: string;
    replyToMessageId?: string;
    replyToChannelId?: string;
    pin?: boolean;
  } & TwitchChatOptions,
  resolved = false,
): string | undefined {
  const senderError = twitchChatOptionsError({ ...step, provider: "twitch" });
  if (senderError) return senderError;
  if (step.replyToChannelId !== undefined)
    return "Twitch replies use a message ID without a channel ID.";
  if (step.pin && step.replyToMessageId !== undefined)
    return "Choose reply or pin, not both.";
  if (
    step.replyToMessageId !== undefined &&
    !(!resolved && step.replyToMessageId.includes("{{")) &&
    (!step.replyToMessageId.length || step.replyToMessageId.length > 512)
  )
    return "Enter a Twitch message ID up to 512 characters.";
  if (!resolved && step.text.includes("{{")) return;
  return chatTextError("twitch", step.text);
}
export function resolveTwitchPinDuration(
  value: number | string | null | undefined,
): number | null {
  if (value === null || value === undefined) return null;
  const duration = parseWholeDecimal(value, "Pin duration");
  if (duration < 30 || duration > 1800)
    throw new Error(
      "Pin duration must be 30–1800 seconds, or until stream end.",
    );
  return duration;
}
export function twitchPinDurationError(
  value: number | string | null | undefined,
): string | undefined {
  if (typeof value === "string" && value.includes("{{")) return;
  try {
    resolveTwitchPinDuration(value);
    return;
  } catch (error) {
    return error instanceof Error ? error.message : "Enter a valid duration.";
  }
}
const duration = Schema.NullOr(
  Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 30, maximum: 1800 }),
  ),
);
/** Initial public sender decision. Live credential generations remain with Accounts. */
export const TwitchChatRouteSchema = Schema.Struct({
  requested_sender: TwitchChatSenderSchema,
  sender: TwitchChatSenderSchema,
  sender_id: account,
  bot_account_id: Schema.optional(account),
  fallback: Schema.Boolean,
  fallback_used: Schema.Boolean,
  unavailable_bot: Schema.Boolean,
});
export type TwitchChatRoute = typeof TwitchChatRouteSchema.Type;
// Historical prepared receipts have no route fields. Partial new routes cannot
// decode as historical plans and silently lose a captured sender decision.
const routeFields = {
  requested_sender: Schema.optional(TwitchChatSenderSchema),
  sender: Schema.optional(TwitchChatSenderSchema),
  sender_id: Schema.optional(account),
  bot_account_id: Schema.optional(account),
  fallback: Schema.optional(Schema.Boolean),
  fallback_used: Schema.optional(Schema.Boolean),
  unavailable_bot: Schema.optional(Schema.Boolean),
};
function routeIssue(
  plan: { account_id: string } & Partial<TwitchChatRoute>,
): true | string {
  if (
    Object.keys(routeFields).every(
      (key) => plan[key as keyof TwitchChatRoute] === undefined,
    )
  )
    return true;
  if (!Schema.is(TwitchChatRouteSchema)(plan))
    return "A new Twitch plan requires a complete sender decision.";
  if (plan.requested_sender === "user")
    return (
      (plan.sender === "user" &&
        plan.sender_id === plan.account_id &&
        plan.bot_account_id === undefined &&
        !plan.fallback &&
        !plan.fallback_used &&
        !plan.unavailable_bot) ||
      "Broadcaster sends must retain their broadcaster identity."
    );
  if (plan.unavailable_bot)
    return (
      (plan.bot_account_id === undefined &&
        plan.sender === "user" &&
        plan.sender_id === plan.account_id &&
        plan.fallback &&
        plan.fallback_used) ||
      "An unavailable bot requires a captured broadcaster fallback."
    );
  return (
    (plan.bot_account_id !== undefined &&
      plan.sender === "bot" &&
      plan.sender_id === plan.bot_account_id &&
      !plan.fallback_used) ||
    "A bot send must retain its captured bot identity."
  );
}
export const TwitchChatSendPlanSchema = Schema.Struct({
  kind: Schema.Literal("twitch-chat-send"),
  account_id: account,
  text: message,
  reply_to_message_id: Schema.optional(id),
  pin: Schema.Boolean,
  ...routeFields,
}).check(
  Schema.makeFilter((value) => {
    if (value.pin && value.reply_to_message_id !== undefined)
      return "Pinned sends cannot be replies.";
    return routeIssue(value);
  }),
);
export type TwitchChatSendPlan = typeof TwitchChatSendPlanSchema.Type;
export const TwitchChatAnnouncementPlanSchema = Schema.Struct({
  kind: Schema.Literal("twitch-chat-announcement"),
  account_id: account,
  text: message,
  color: TwitchAnnouncementColorSchema,
  ...routeFields,
}).check(Schema.makeFilter(routeIssue));
export type TwitchChatAnnouncementPlan =
  typeof TwitchChatAnnouncementPlanSchema.Type;
export function twitchChatRouteMatches(
  options: TwitchChatOptions,
  plan: Partial<TwitchChatRoute>,
): boolean {
  return (
    (plan.requested_sender ?? "user") === (options.twitchSender ?? "user") &&
    (plan.fallback ?? false) === (options.twitchFallback ?? false)
  );
}
export function twitchChatSendPlanMatches(
  step: TwitchChatStep,
  plan: TwitchChatSendPlan,
): boolean {
  return (
    twitchChatRouteMatches(step, plan) &&
    plan.text === step.text &&
    plan.pin === (step.pin ?? false) &&
    plan.reply_to_message_id === step.replyToMessageId
  );
}
export function twitchChatAnnouncementPlanMatches(
  operation: Extract<TwitchChatOperation, { type: "chat-announcement" }>,
  plan: TwitchChatAnnouncementPlan,
): boolean {
  return (
    twitchChatRouteMatches(operation, plan) &&
    plan.text === operation.text &&
    plan.color === operation.color
  );
}
export const TwitchChatPinPlanSchema = Schema.Struct({
  kind: Schema.Literal("twitch-chat-pin"),
  action: Schema.Literals(["pin", "update", "remove"]),
  account_id: account,
  message_id: id,
  duration_seconds: duration,
}).check(
  Schema.makeFilter(
    (value) =>
      value.action !== "remove" ||
      value.duration_seconds === null ||
      "Removing a pin has no duration.",
  ),
);
export type TwitchChatPinPlan = typeof TwitchChatPinPlanSchema.Type;
export type TwitchChatOperation = Extract<
  AutomationPlatformOperation,
  {
    type:
      | "chat-announcement"
      | "chat-pin-get"
      | "chat-pin"
      | "chat-pin-update"
      | "chat-pin-remove";
  }
>;
export const isTwitchChatOperation = (
  op: AutomationPlatformOperation,
): op is TwitchChatOperation =>
  op.type === "chat-announcement" ||
  op.type === "chat-pin-get" ||
  op.type === "chat-pin" ||
  op.type === "chat-pin-update" ||
  op.type === "chat-pin-remove";
export const TwitchPinnedChatWireSchema = Schema.Struct({
  message_id: id,
  broadcaster_id: account,
  sender_user_id: id,
  sender_user_login: text(100).check(Schema.isMinLength(1)),
  sender_user_name: text(200).check(Schema.isMinLength(1)),
  pinned_by_user_id: id,
  pinned_by_user_login: text(100).check(Schema.isMinLength(1)),
  pinned_by_user_name: text(200).check(Schema.isMinLength(1)),
  message: Schema.Struct({ text: text(2000) }),
  starts_at: text(100).check(Schema.isMinLength(1)),
  ends_at: Schema.NullOr(text(100).check(Schema.isMinLength(1))),
  updated_at: text(100).check(Schema.isMinLength(1)),
});
const pinFields = {
  found: Schema.Literal(true),
  message_id: id,
  broadcaster_id: account,
  sender_id: id,
  sender_login: text(100),
  sender_name: text(200),
  pinner_id: id,
  pinner_login: text(100),
  pinner_name: text(200),
  text: text(2000),
  starts_at: text(100),
  ends_at: Schema.NullOr(text(100)),
  updated_at: text(100),
};
export const TwitchPinnedChatResultSchema = Schema.Union([
  Schema.Struct({ found: Schema.Literal(false) }),
  Schema.Struct(pinFields),
]);
export type TwitchPinnedChatResult = typeof TwitchPinnedChatResultSchema.Type;
export const twitchPinnedChatResultFields = Object.keys(pinFields);
const senderResultFields = {
  sender: Schema.optional(TwitchChatSenderSchema),
  sender_id: Schema.optional(account),
  fallback_used: Schema.optional(Schema.Boolean),
};
function senderResultIssue(value: {
  sender?: TwitchChatSender;
  sender_id?: string;
  fallback_used?: boolean;
}): true | string {
  if (
    value.sender === undefined &&
    value.sender_id === undefined &&
    value.fallback_used === undefined
  )
    return true;
  return (
    (value.sender !== undefined &&
      value.sender_id !== undefined &&
      value.fallback_used !== undefined &&
      (!value.fallback_used || value.sender === "user")) ||
    "A sender result requires the actual identity and fallback decision."
  );
}
export const TwitchChatSendResultSchema = Schema.Struct({
  ok: Schema.Literal(true),
  message_id: id,
  ...senderResultFields,
}).check(Schema.makeFilter(senderResultIssue));
export const TwitchChatAnnouncementResultSchema = Schema.Struct({
  acknowledged: Schema.Boolean,
  ...senderResultFields,
}).check(Schema.makeFilter(senderResultIssue));
export type TwitchChatSendResult = typeof TwitchChatSendResultSchema.Type;
export type TwitchChatAnnouncementResult =
  typeof TwitchChatAnnouncementResultSchema.Type;
const senderResultCapacity = {
  sender: "user",
  sender_id: "\u0000".repeat(100),
  fallback_used: false,
};
export const twitchChatSendResultCapacity = {
  ok: false,
  message_id: "\u0000".repeat(512),
  ...senderResultCapacity,
};
export const twitchChatSendExample = {
  ok: true,
  message_id: "preview-message",
  sender: "user",
  sender_id: "123",
  fallback_used: false,
};
export const twitchPinnedChatExample = {
  found: true,
  message_id: "message-1",
  broadcaster_id: "123",
  sender_id: "456",
  sender_login: "alex",
  sender_name: "Alex",
  pinner_id: "123",
  pinner_login: "broadcaster",
  pinner_name: "Broadcaster",
  text: "Welcome to the stream!",
  starts_at: "2026-01-01T00:00:00Z",
  ends_at: null,
  updated_at: "2026-01-01T00:00:00Z",
};
export const twitchChatResultCapacity = (
  op: TwitchChatOperation,
): AutomationPlatformResult =>
  op.type === "chat-announcement"
    ? { acknowledged: false, ...senderResultCapacity }
    : op.type !== "chat-pin-get"
      ? { acknowledged: false }
      : {
          found: false,
          ...Object.fromEntries(
            Object.entries({
              message_id: 512,
              broadcaster_id: 100,
              sender_id: 512,
              sender_login: 100,
              sender_name: 200,
              pinner_id: 512,
              pinner_login: 100,
              pinner_name: 200,
              text: 2000,
              starts_at: 100,
              ends_at: 100,
              updated_at: 100,
            }).map(([key, max]) => [key, "\u0000".repeat(max)]),
          ),
        };
export const twitchChatExample = (
  op: TwitchChatOperation,
): AutomationPlatformResult =>
  op.type === "chat-pin-get"
    ? twitchPinnedChatExample
    : op.type === "chat-announcement"
      ? {
          acknowledged: true,
          sender: op.twitchSender ?? "user",
          sender_id: op.twitchSender === "bot" ? "456" : "123",
          fallback_used: false,
        }
      : { acknowledged: true };
