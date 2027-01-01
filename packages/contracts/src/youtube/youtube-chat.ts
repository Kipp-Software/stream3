import * as Schema from "effect/Schema";
import type { AutomationStep } from "../automation/automation";
import { chatTextError } from "../broadcast/live";
import { kickReplyTargetError } from "../kick/kick-chat";
import {
  YoutubeModerationIdentitySchema as identity,
  youtubeModerationIdentityByteLimit,
} from "./youtube-moderation";

export const YoutubeChatSenderSchema = Schema.Literals(["user", "bot"]);
export type YoutubeChatSender = typeof YoutubeChatSenderSchema.Type;
export const youtubeChatOptions = {
  youtubeSender: Schema.optional(YoutubeChatSenderSchema),
  youtubeFallback: Schema.optional(Schema.Boolean),
  youtubeBroadcastId: Schema.optional(
    Schema.String.check(Schema.isMaxLength(2000)),
  ),
};
export const YoutubeChatOptionsSchema = Schema.Struct(youtubeChatOptions);
export type YoutubeChatOptions = typeof YoutubeChatOptionsSchema.Type;
export function youtubeChatOptionsError(
  value: YoutubeChatOptions & { provider: string },
  resolved = false,
): string | undefined {
  if (
    value.provider !== "youtube" &&
    (value.youtubeSender !== undefined ||
      value.youtubeFallback !== undefined ||
      value.youtubeBroadcastId !== undefined)
  )
    return "YouTube sender and broadcast options are supported only for YouTube.";
  if (value.youtubeFallback && value.youtubeSender !== "bot")
    return "Choose YouTube bot before enabling broadcaster fallback.";
  if (
    value.youtubeBroadcastId !== undefined &&
    !(
      Schema.is(identity)(value.youtubeBroadcastId) ||
      (!resolved && /^\{\{\s*[\w.]+\s*\}\}$/.test(value.youtubeBroadcastId))
    )
  )
    return "Choose an exact YouTube broadcast ID or a whole broadcast ID reference.";
}
export const YoutubeChatSendPlanSchema = Schema.Struct({
  kind: Schema.Literal("youtube-chat-send"),
  account_id: identity,
  sender: YoutubeChatSenderSchema,
  bot_account_id: Schema.optional(identity),
  fallback: Schema.Boolean,
  text: Schema.String.check(
    Schema.makeFilter((value) => chatTextError("youtube", value) === undefined),
  ),
  broadcast_id: identity,
  live_chat_id: identity,
}).check(
  Schema.makeFilter((plan) => {
    if (
      plan.sender === "user" &&
      (plan.fallback || plan.bot_account_id !== undefined)
    )
      return "Broadcaster sends cannot select bot credentials or fallback.";
    if (plan.sender === "bot" && !plan.bot_account_id && !plan.fallback)
      return "An unavailable bot requires explicit broadcaster fallback.";
    return true;
  }),
);
export type YoutubeChatSendPlan = typeof YoutubeChatSendPlanSchema.Type;
export function youtubeChatSendPlanMatches(
  message: YoutubeChatOptions & { text: string },
  plan: YoutubeChatSendPlan,
): boolean {
  return (
    plan.text === message.text &&
    plan.sender === (message.youtubeSender ?? "user") &&
    plan.fallback === (message.youtubeFallback ?? false) &&
    (message.youtubeBroadcastId === undefined ||
      plan.broadcast_id === message.youtubeBroadcastId)
  );
}
export type YoutubeChatStep = Extract<AutomationStep, { type: "chat" }> & {
  provider: "youtube";
};
export function youtubeChatStepError(
  step: {
    text: string;
    pin?: boolean;
    replyToMessageId?: string;
    replyToChannelId?: string;
    youtubeSender?: YoutubeChatSender;
    youtubeFallback?: boolean;
    youtubeBroadcastId?: string;
  },
  resolved = false,
): string | undefined {
  const optionsError = youtubeChatOptionsError(
    { ...step, provider: "youtube" },
    resolved,
  );
  if (optionsError) return optionsError;
  if (step.pin !== undefined) return "Pin is supported only for Twitch.";
  const reply = kickReplyTargetError(
    { ...step, provider: "youtube" },
    resolved,
  );
  if (reply) return reply;
  if (!resolved && step.text.includes("{{")) return;
  if (step.text.trimStart().startsWith("!"))
    return "Automation replies cannot start with a command prefix";
  return chatTextError("youtube", step.text);
}
export const YoutubeChatSendResultSchema = Schema.Struct({
  ok: Schema.Literal(true),
  message_id: Schema.NullOr(identity),
  details_available: Schema.Boolean,
  sender: Schema.optional(YoutubeChatSenderSchema),
  fallback_used: Schema.optional(Schema.Boolean),
});
export const YoutubePollResultSchema = Schema.Union([
  Schema.Struct({
    acknowledged: Schema.Literal(true),
    details_available: Schema.Literal(false),
  }),
  Schema.Struct({
    acknowledged: Schema.Literal(true),
    details_available: Schema.Literal(true),
    poll_id: identity,
    title: Schema.String.check(Schema.isMaxLength(2000)),
    status: Schema.Literals(["active", "closed"]),
  }),
]);
// Two JSON bytes per identity byte covers escaping within the native identity bound.
const identityCapacity = "\\".repeat(youtubeModerationIdentityByteLimit);
export const youtubePollResultCapacity = {
  acknowledged: true,
  details_available: true,
  poll_id: identityCapacity,
  title: "\u0000".repeat(2000),
  status: "active",
};
export const youtubeChatResultCapacity = {
  sender: "user",
  fallback_used: false,
  ok: true,
  message_id: identityCapacity,
  details_available: true,
};
export const youtubeChatExample = {
  sender: "user",
  fallback_used: false,
  ok: true,
  message_id: "preview-youtube-message",
  details_available: true,
};
