import { OperationError, RequestError } from "@stream3/workflows/errors";
import * as Schema from "effect/Schema";
import {
  TwitchPinnedChatWireSchema,
  twitchChatStepError,
  resolveTwitchPinDuration,
  chatTextError,
  type AccountConnection,
  type AutomationPlatformResult,
  type TwitchChatStep,
  type TwitchChatSendPlan,
  type TwitchChatAnnouncementPlan,
  type TwitchChatPinPlan,
  type TwitchChatOperation,
  type TwitchChatOptions,
  type TwitchChatRoute,
  TwitchChatSendPlanSchema,
  TwitchChatAnnouncementPlanSchema,
  twitchChatOptionsError,
} from "@stream3/contracts";
import { isProviderTimestamp } from "@stream3/providers/provider-time";
import { ProviderError } from "@stream3/providers/accounts";

import type { TwitchModerationDispatch } from "./twitch-shield.ts";
export const twitchChatActions = {
  "chat-announcement": "announcement",
  "chat-pin-get": "read",
  "chat-pin": "pin",
  "chat-pin-update": "update",
  "chat-pin-remove": "remove",
} as const satisfies Record<TwitchChatOperation["type"], string>;
export class TwitchChatError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
/** Only produced from a fully decoded explicit is_sent:false response. */
class TwitchChatNondelivery extends TwitchChatError {}
export type TwitchChatSelection = {
  sender: "user" | "bot";
  sender_id: string;
  fallback_used: boolean;
};
type ChatRequest = (url: string, init?: RequestInit) => Promise<unknown>;
export type TwitchChatRouting = {
  botAccountId?: string;
  requestBot?: ChatRequest;
  select?: (selection: TwitchChatSelection) => void;
};
function captureChatRoute(
  accountId: string,
  options: TwitchChatOptions,
  routing: TwitchChatRouting,
): TwitchChatRoute {
  const invalid = twitchChatOptionsError({ ...options, provider: "twitch" });
  if (invalid) throw new TwitchChatError("failure", invalid);
  const requested = options.twitchSender ?? "user";
  const botId = requested === "bot" ? routing.botAccountId : undefined;
  const unavailable = requested === "bot" && botId === undefined;
  if (unavailable && !options.twitchFallback)
    throw new TwitchChatError(
      "failure",
      "Connect the Twitch bot with the required send permissions or enable broadcaster fallback.",
    );
  if (botId !== undefined && !routing.requestBot)
    throw new TwitchChatError(
      "failure",
      "The captured Twitch bot is unavailable. Refresh Connections before sending.",
    );
  return Object.freeze({
    requested_sender: requested,
    sender: botId === undefined ? "user" : "bot",
    sender_id: botId ?? accountId,
    ...(botId !== undefined ? { bot_account_id: botId } : {}),
    fallback: options.twitchFallback ?? false,
    fallback_used: unavailable,
    unavailable_bot: unavailable,
  });
}
const hasExplicitRoute = (options: TwitchChatOptions) =>
  options.twitchSender !== undefined || options.twitchFallback !== undefined;
/** One prepared route and one retained owner. A different sender requires proven nondelivery. */
async function executeChatRoute(
  action: "send" | "announcement",
  accountId: string,
  route: TwitchChatRoute,
  request: ChatRequest,
  routing: TwitchChatRouting,
  check: () => void,
  perform: (
    request: ChatRequest,
    selection: TwitchChatSelection,
  ) => Promise<AutomationPlatformResult>,
): Promise<AutomationPlatformResult> {
  const requestBot = routing.requestBot;
  const select = routing.select;
  const attempt = async (selection: TwitchChatSelection) => {
    check();
    const captured = Object.freeze({ ...selection });
    select?.(captured);
    return perform(captured.sender === "bot" ? requestBot! : request, captured);
  };
  try {
    return await attempt({
      sender: route.sender,
      sender_id: route.sender_id,
      fallback_used: route.fallback_used,
    });
  } catch (error) {
    const refused =
      error instanceof TwitchChatNondelivery ||
      (error instanceof ProviderError &&
        (action === "send" ? [400, 401, 403, 422] : [400, 401]).includes(
          error.status,
        ));
    if (route.sender !== "bot" || !route.fallback || !refused) throw error;
    return attempt({
      sender: "user",
      sender_id: accountId,
      fallback_used: true,
    });
  }
}
export type TwitchChatAdmission =
  | {
      kind: "automation";
      prepare?: (plan: TwitchChatSendPlan) => Promise<void>;
    }
  | { kind: "reserved-direct" };
const text = (max: number) =>
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(max));
const identity = Schema.Struct({
  message_id: text(512),
  broadcaster_id: text(100),
});
const pinEnvelope = <T extends Schema.Top>(row: T) =>
  Schema.Struct({ data: Schema.Array(row).check(Schema.isMaxLength(1)) });
export function projectTwitchChatPin(
  value: unknown,
  accountId: string,
): AutomationPlatformResult {
  const row = Schema.decodeUnknownSync(pinEnvelope(TwitchPinnedChatWireSchema))(
    value,
  ).data[0];
  if (!row) return { found: false };
  if (
    row.broadcaster_id !== accountId ||
    !isProviderTimestamp(row.starts_at) ||
    !isProviderTimestamp(row.updated_at) ||
    (row.ends_at !== null && !isProviderTimestamp(row.ends_at))
  )
    throw new TwitchChatError(
      "failure",
      "Twitch returned invalid pinned-message details.",
    );
  return {
    found: true,
    message_id: row.message_id,
    broadcaster_id: row.broadcaster_id,
    sender_id: row.sender_user_id,
    sender_login: row.sender_user_login,
    sender_name: row.sender_user_name,
    pinner_id: row.pinned_by_user_id,
    pinner_login: row.pinned_by_user_login,
    pinner_name: row.pinned_by_user_name,
    text: row.message.text,
    starts_at: row.starts_at,
    ends_at: row.ends_at,
    updated_at: row.updated_at,
  };
}
export type TwitchChatDelivery =
  | { kind: "sent"; messageId: string }
  | { kind: "dropped"; code?: string };
export function twitchChatDelivery(
  value: unknown,
): TwitchChatDelivery | undefined {
  try {
    const row = Schema.decodeUnknownSync(
      Schema.Struct({
        data: Schema.Array(
          Schema.Struct({
            is_sent: Schema.Boolean,
            drop_reason: Schema.optional(
              Schema.NullOr(Schema.Struct({ code: Schema.String })),
            ),
            message_id: Schema.String.check(Schema.isMaxLength(512)),
          }),
        ).check(Schema.isBetweenLength(1, 1)),
      }),
    )(value).data[0]!;
    if (!row.is_sent) {
      // Only documented machine codes are safe diagnostics; never retain provider message text.
      const code = row.drop_reason?.code;
      return {
        kind: "dropped",
        ...(code &&
        [
          "banned",
          "timed_out",
          "automod_held",
          "message_rejected",
          "msg_duplicate",
          "msg_ratelimit",
          "msg_banned",
          "msg_timedout",
          "msg_requires_verified_phone_number",
          "msg_followersonly",
          "msg_subsonly",
          "msg_emoteonly",
          "msg_slowmode",
        ].includes(code)
          ? { code }
          : {}),
      };
    }
    if (row.message_id) return { kind: "sent", messageId: row.message_id };
  } catch {}
  return undefined;
}
export function twitchChatFailure(
  action: "send" | "announcement" | "pin" | "update" | "remove" | "read",
  state: TwitchModerationDispatch,
  delivery: TwitchChatDelivery | undefined,
  error: unknown,
  selection?: TwitchChatSelection,
): AutomationPlatformResult {
  if (action === "send" && state.phase === "response" && state.status === 200) {
    if (delivery?.kind === "sent")
      return { ok: true, message_id: delivery.messageId, ...selection };
    if (delivery?.kind === "dropped")
      throw new TwitchChatNondelivery(
        "failure",
        delivery.code
          ? `Twitch did not send the message (${delivery.code}). Check the channel's chat rules.`
          : "Twitch did not send the message. Check the channel's chat rules.",
      );
  }
  if (
    action !== "send" &&
    action !== "read" &&
    state.phase === "response" &&
    state.status === 204
  )
    return { acknowledged: true, ...selection };
  const rejected =
    action === "send"
      ? [400, 401, 403, 422, 429]
      : action === "announcement"
        ? [400, 401, 429]
        : action === "pin"
          ? [400, 401, 403, 404, 409, 429]
          : [400, 401, 403, 404, 429];
  if (state.phase === "response" && rejected.includes(state.status))
    throw new TwitchChatError(
      "failure",
      `Twitch rejected the chat request (HTTP ${state.status}).`,
    );
  if (action !== "read" && state.phase !== "idle")
    throw new TwitchChatError(
      "unknown",
      "Twitch did not confirm the chat request. Check the channel before trying again.",
    );
  if (error instanceof TwitchChatError) throw error;
  throw new TwitchChatError(
    "failure",
    error instanceof RequestError
      ? error.message
      : "Could not complete the Twitch chat request. Check the connection and permissions.",
  );
}
const endpoint = (accountId: string, extras: Record<string, string> = {}) =>
  `https://api.twitch.tv/helix/chat/pins?${new URLSearchParams({ broadcaster_id: accountId, moderator_id: accountId, ...extras })}`;
export async function executeTwitchChatSend(
  account: AccountConnection,
  step: TwitchChatStep,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
  admission: TwitchChatAdmission,
  routing: TwitchChatRouting = {},
): Promise<AutomationPlatformResult> {
  if (!account.accountId || twitchChatStepError(step, true))
    throw new TwitchChatError(
      "failure",
      "Enter a valid message; replies cannot be pinned atomically.",
    );
  const selected = { ...step };
  const capturedRouting = { ...routing };
  const route = captureChatRoute(account.accountId, selected, capturedRouting);
  const plan = Object.freeze(
    Schema.decodeUnknownSync(TwitchChatSendPlanSchema)({
      kind: "twitch-chat-send",
      account_id: account.accountId,
      text: selected.text,
      pin: selected.pin ?? false,
      ...(selected.replyToMessageId !== undefined
        ? { reply_to_message_id: selected.replyToMessageId }
        : {}),
      ...route,
    }),
  );
  check();
  if (admission.kind === "automation") {
    if (!admission.prepare)
      throw new TwitchChatError(
        "failure",
        "Run Twitch sends through the prepared automation boundary.",
      );
    await admission.prepare({ ...plan });
    check();
  }
  return executeChatRoute(
    "send",
    plan.account_id,
    route,
    request,
    capturedRouting,
    check,
    async (send, selection) => {
      const value = await send("https://api.twitch.tv/helix/chat/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          broadcaster_id: plan.account_id,
          sender_id: selection.sender_id,
          message: plan.text,
          ...(plan.reply_to_message_id !== undefined
            ? { reply_parent_message_id: plan.reply_to_message_id }
            : {}),
          ...(plan.pin ? { pin: true } : {}),
        }),
      });
      return twitchChatFailure(
        "send",
        { phase: "response", status: 200 },
        twitchChatDelivery(value),
        undefined,
        hasExplicitRoute(selected) ? selection : undefined,
      );
    },
  );
}
export async function executeTwitchChatOperation(
  account: AccountConnection,
  operation: TwitchChatOperation,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
  prepare?: (
    plan: TwitchChatAnnouncementPlan | TwitchChatPinPlan,
  ) => Promise<void>,
  routing: TwitchChatRouting = {},
): Promise<AutomationPlatformResult> {
  const accountId = account.accountId;
  if (!accountId) throw new TwitchChatError("failure", "Connect Twitch first.");
  const selected = structuredClone(operation);
  check();
  if (selected.type === "chat-pin-get") {
    const value = await request(endpoint(accountId));
    check();
    return projectTwitchChatPin(value, accountId);
  }
  if (!prepare)
    throw new TwitchChatError(
      "failure",
      "Run chat mutations through the prepared automation boundary.",
    );
  if (selected.type === "chat-announcement") {
    if (chatTextError("twitch", selected.text))
      throw new TwitchChatError(
        "failure",
        "Enter an announcement of at most 500 characters.",
      );
    const capturedRouting = { ...routing };
    const route = captureChatRoute(accountId, selected, capturedRouting);
    const plan = Object.freeze(
      Schema.decodeUnknownSync(TwitchChatAnnouncementPlanSchema)({
        kind: "twitch-chat-announcement",
        account_id: accountId,
        text: selected.text,
        color: selected.color,
        ...route,
      }),
    );
    await prepare({ ...plan });
    check();
    return executeChatRoute(
      "announcement",
      accountId,
      route,
      request,
      capturedRouting,
      check,
      async (send, selection) => {
        await send(
          `https://api.twitch.tv/helix/chat/announcements?${new URLSearchParams({ broadcaster_id: plan.account_id, moderator_id: selection.sender_id })}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ message: plan.text, color: plan.color }),
          },
        );
        return {
          acknowledged: true,
          ...(hasExplicitRoute(selected) ? selection : undefined),
        };
      },
    );
  }
  let messageId: string;
  if (selected.type === "chat-pin") messageId = selected.messageId;
  else {
    const row = Schema.decodeUnknownSync(pinEnvelope(identity))(
      await request(endpoint(accountId)),
    ).data[0];
    check();
    if (!row || row.broadcaster_id !== accountId)
      throw new TwitchChatError(
        "failure",
        "No matching current pinned message is available.",
      );
    messageId = row.message_id;
  }
  const action = twitchChatActions[selected.type];
  const plan: TwitchChatPinPlan = {
    kind: "twitch-chat-pin",
    account_id: accountId,
    action,
    message_id: messageId,
    duration_seconds:
      selected.type === "chat-pin-remove"
        ? null
        : resolveTwitchPinDuration(selected.duration),
  };
  await prepare({ ...plan });
  check();
  await request(
    endpoint(accountId, {
      message_id: plan.message_id,
      ...(plan.duration_seconds !== null
        ? { duration_seconds: String(plan.duration_seconds) }
        : {}),
    }),
    {
      method:
        action === "pin" ? "PUT" : action === "update" ? "PATCH" : "DELETE",
    },
  );
  return { acknowledged: true };
}
