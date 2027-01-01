import * as Schema from "effect/Schema";
import { chatTextError } from "../broadcast/live";
import { KickUserIdSchema } from "./kick-ban";
export const KickChatSenderSchema = Schema.Literals([
  "user",
  "bot",
  "bot-account",
]);
export type KickChatSender = typeof KickChatSenderSchema.Type;
/** Reply identity is explicit; normalized chat IDs must never be sent to Kick. */
export const KickMessageIdSchema = Schema.String.check(
  Schema.isPattern(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  ),
);
export const kickMessageId = Schema.is(KickMessageIdSchema);
export const kickChatOptions = {
  kickSender: Schema.optional(KickChatSenderSchema),
  kickFallback: Schema.optional(Schema.Boolean),
};
export const KickChatOptionsSchema = Schema.Struct(kickChatOptions);
export type KickChat = {
  provider: "kick";
  text: string;
  replyToMessageId?: string;
  replyToChannelId?: string;
} & typeof KickChatOptionsSchema.Type;
export type KickReply = KickChat & {
  replyToMessageId: string;
  replyToChannelId: string;
};
export function kickReplyTargetError(
  value: {
    provider: string;
    replyToMessageId?: string;
    replyToChannelId?: string;
  },
  resolved: boolean,
): string | undefined {
  if (
    value.replyToMessageId === undefined &&
    value.replyToChannelId === undefined
  )
    return;
  if (value.provider !== "kick")
    return "Reply targeting is supported only for Kick.";
  const reference = (text: string) => /^\{\{\s*[\w.]+\s*\}\}$/.test(text);
  const message = value.replyToMessageId ?? "",
    channel = value.replyToChannelId ?? "";
  if (!(kickMessageId(message) || (!resolved && reference(message))))
    return "Choose a Kick message UUID or a whole message ID reference.";
  if (!(
    (/^[1-9]\d*$/.test(channel) && Number.isSafeInteger(Number(channel))) ||
    (!resolved && reference(channel))
  ))
    return "Choose the message's Kick channel ID or a whole channel ID reference.";
}
export function kickChatOptionsError(value: {
  provider: string;
  kickSender?: KickChatSender;
  kickFallback?: boolean;
}): string | undefined {
  if (
    value.provider !== "kick" &&
    (value.kickSender !== undefined || value.kickFallback !== undefined)
  )
    return "Kick sender options are supported only for Kick.";
  if (
    value.kickFallback &&
    value.kickSender !== "bot" &&
    value.kickSender !== "bot-account"
  )
    return "Choose Kick bot before enabling fallback to your connected user.";
}
/** Public decision only. Credential material and live generation fences stay with Accounts. */
export const KickChatSendPlanSchema = Schema.Struct({
  kind: Schema.Literal("kick-chat-send"),
  account_id: KickUserIdSchema,
  sender: KickChatSenderSchema,
  bot_account_id: Schema.optional(KickUserIdSchema),
  fallback: Schema.Boolean,
  text: Schema.String.check(
    Schema.makeFilter((value) => chatTextError("kick", value) === undefined),
  ),
  reply_to_message_id: Schema.optional(KickMessageIdSchema),
  reply_to_channel_id: Schema.optional(KickUserIdSchema),
}).check(
  Schema.makeFilter((plan) => {
    if (plan.sender !== "bot-account" && plan.bot_account_id !== undefined)
      return "Only a separate bot-account send selects a bot credential.";
    if (
      plan.sender === "bot-account" &&
      plan.bot_account_id === undefined &&
      !plan.fallback
    )
      return "An unavailable bot account requires explicit broadcaster fallback.";
    if (plan.sender === "user" && plan.fallback)
      return "Broadcaster sends cannot select bot fallback.";
    if (
      (plan.reply_to_message_id === undefined) !==
        (plan.reply_to_channel_id === undefined) ||
      (plan.reply_to_channel_id !== undefined &&
        plan.reply_to_channel_id !== plan.account_id)
    )
      return "A reply must target the captured broadcaster channel.";
    return true;
  }),
);
export type KickChatSendPlan = typeof KickChatSendPlanSchema.Type;
export function kickChatSendPlanMatches(
  message: Omit<KickChat, "provider">,
  plan: KickChatSendPlan,
): boolean {
  return (
    plan.text === message.text &&
    plan.sender === (message.kickSender ?? "user") &&
    plan.fallback === (message.kickFallback ?? false) &&
    plan.reply_to_message_id === message.replyToMessageId &&
    plan.reply_to_channel_id === message.replyToChannelId
  );
}
export function kickChatError(
  value: KickChat,
  resolved = false,
  allowCommands = false,
): string | undefined {
  const invalid =
    kickChatOptionsError(value) ?? kickReplyTargetError(value, resolved);
  if (invalid) return invalid;
  if (!resolved && value.text.includes("{{")) return;
  if (!allowCommands && value.text.trimStart().startsWith("!"))
    return "Automation replies cannot start with a command prefix.";
  return chatTextError("kick", value.text);
}
export const KickChatResultSchema = Schema.Struct({
  ok: Schema.Literal(true),
  details_available: Schema.Boolean,
  message_id: Schema.optional(KickMessageIdSchema),
  sender: KickChatSenderSchema,
  fallback_used: Schema.Boolean,
});
export type KickChatResult = typeof KickChatResultSchema.Type;
export const kickChatResultCapacity = {
  ok: true,
  details_available: false,
  message_id: "00000000-0000-0000-0000-000000000000",
  sender: "bot-account",
  fallback_used: false,
};
