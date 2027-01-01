import { OperationError } from "@stream3/workflows/errors";
import * as Schema from "effect/Schema";
import {
  kickChatError,
  kickMessageId,
  type KickChat,
  type KickChatResult,
  KickChatSendPlanSchema,
  type KickChatSendPlan,
  type KickChatSender,
} from "@stream3/contracts";
export class KickChatError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
export type KickChatDispatch =
  | { phase: "idle" }
  | { phase: "dispatched" }
  | { phase: "response"; status: number };
export type KickChatDelivery =
  | { type: "accepted"; result: KickChatResult }
  | { type: "declined" }
  | { type: "unconfirmed" };
export function kickChatDelivery(
  value: unknown,
  sender: KickChatSender,
  fallback_used: boolean,
): KickChatDelivery {
  const data =
    value && typeof value === "object" && "data" in value
      ? value.data
      : undefined;
  if (!data || typeof data !== "object" || !("is_sent" in data))
    return { type: "unconfirmed" };
  if (data.is_sent === false) return { type: "declined" };
  if (data.is_sent !== true) return { type: "unconfirmed" };
  const messageId =
    "message_id" in data &&
    typeof data.message_id === "string" &&
    kickMessageId(data.message_id)
      ? data.message_id
      : undefined;
  return {
    type: "accepted",
    result: {
      ok: true,
      details_available: messageId !== undefined,
      ...(messageId ? { message_id: messageId } : {}),
      sender,
      fallback_used,
    },
  };
}
export function kickChatFailure(
  state: KickChatDispatch,
  delivery: KickChatDelivery,
  error: unknown,
): KickChatResult {
  if (delivery.type === "accepted") return delivery.result;
  if (delivery.type === "declined")
    throw new KickChatError(
      "failure",
      "Kick declined this message. Check chat rules and the target message.",
    );
  const rejected =
    state.phase === "response" &&
    [400, 401, 403, 404, 429].includes(state.status);
  if (state.phase === "idle" && error instanceof KickChatError) throw error;
  throw new KickChatError(
    state.phase === "idle" || rejected ? "failure" : "unknown",
    state.phase === "idle" || rejected
      ? "Kick could not send the message. Check the connection, channel, message and chat:write permission."
      : "Kick did not confirm delivery. Check chat before trying again.",
  );
}
type KickChatRequest = (url: string, init?: RequestInit) => Promise<unknown>;
export type KickChatRouting = {
  /** Once-captured eligible bot identity. Absence is a known pre-dispatch unavailability. */
  botAccountId?: string;
  requestBot?: KickChatRequest;
  prepare?: (plan: KickChatSendPlan) => Promise<void>;
};
export function prepareKickChatSend(
  message: KickChat,
  accountId: string,
  botAccountId?: string,
  allowCommands = false,
): KickChatSendPlan {
  const invalid = kickChatError(message, true, allowCommands);
  if (invalid) throw new KickChatError("failure", invalid);
  try {
    return Object.freeze(
      Schema.decodeUnknownSync(KickChatSendPlanSchema)({
        kind: "kick-chat-send",
        account_id: accountId,
        sender: message.kickSender ?? "user",
        ...(message.kickSender === "bot-account" && botAccountId !== undefined
          ? { bot_account_id: botAccountId }
          : {}),
        fallback: message.kickFallback ?? false,
        text: message.text,
        ...(message.replyToMessageId !== undefined
          ? { reply_to_message_id: message.replyToMessageId }
          : {}),
        ...(message.replyToChannelId !== undefined
          ? { reply_to_channel_id: message.replyToChannelId }
          : {}),
      }),
    );
  } catch {
    throw new KickChatError(
      "failure",
      message.kickSender === "bot-account" && botAccountId === undefined
        ? "Connect a Kick bot account with chat:write or enable broadcaster fallback."
        : "The Kick sender or reply channel is invalid. Reconnect and choose a message from the connected channel.",
    );
  }
}
/** One logical send, with a second sender only after confirmed refusal of the first. */
export async function sendKickChat(
  message: KickChat,
  accountId: string,
  request: KickChatRequest,
  check: () => void,
  observation: {
    state: () => KickChatDispatch;
    delivery: () => KickChatDelivery;
    select: (sender: KickChatSender, fallback: boolean) => void;
  },
  allowCommands = false,
  routing: KickChatRouting = {},
): Promise<KickChatResult> {
  const plan = prepareKickChatSend(
    message,
    accountId,
    routing.botAccountId,
    allowCommands,
  );
  const requestBot = routing.requestBot;
  if (plan.bot_account_id !== undefined && !requestBot)
    throw new KickChatError(
      "failure",
      "The selected Kick bot account is unavailable. Refresh Connections before sending.",
    );
  check();
  await routing.prepare?.(plan);
  const attempt = async (sender: KickChatSender, fallback: boolean) => {
    check();
    observation.select(sender, fallback);
    try {
      await (sender === "bot-account" ? requestBot! : request)(
        "https://api.kick.com/public/v1/chat",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...(sender !== "bot"
              ? { broadcaster_user_id: Number(plan.account_id) }
              : {}),
            content: plan.text,
            type: sender === "bot-account" ? "user" : sender,
            ...(plan.reply_to_message_id !== undefined
              ? { reply_to_message_id: plan.reply_to_message_id }
              : {}),
          }),
        },
      );
      return kickChatFailure(
        observation.state(),
        observation.delivery(),
        undefined,
      );
    } catch (error) {
      return kickChatFailure(
        observation.state(),
        observation.delivery(),
        error,
      );
    }
  };
  const sender = plan.sender;
  if (sender === "bot-account" && plan.bot_account_id === undefined)
    return attempt("user", true);
  try {
    return await attempt(sender, false);
  } catch (error) {
    const state = observation.state();
    const safeFallback =
      observation.delivery().type === "declined" ||
      (state.phase === "response" && [400, 403, 404].includes(state.status));
    if (sender === "user" || !plan.fallback || !safeFallback) throw error;
    check();
    return attempt("user", true);
  }
}
