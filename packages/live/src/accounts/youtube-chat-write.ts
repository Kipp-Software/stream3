import * as Schema from "effect/Schema";
import { decodeProvider } from "@stream3/providers/accounts";
import {
  YoutubeModerationIdentitySchema,
  YoutubeChatSendPlanSchema,
  type YoutubeChatSendPlan,
  chatTextError,
} from "@stream3/contracts";
import type {
  AccountConnection,
  AutomationPlatformOperation,
  AutomationPlatformResult,
} from "@stream3/contracts";
import { OperationError } from "@stream3/workflows/errors";
import {
  liveProviders,
  youtube,
  url,
  type AccountRequest,
} from "./provider-live.ts";

export type YoutubeChatWrite =
  | {
      type: "send";
      text: string;
      youtubeSender?: "user" | "bot";
      youtubeFallback?: boolean;
      youtubeBroadcastId?: string;
    }
  | Extract<
      AutomationPlatformOperation,
      { provider: "youtube"; type: "poll-create" | "poll-end" }
    >;
export type YoutubeChatDispatch =
  | { phase: "idle" }
  | { phase: "dispatched" }
  | { phase: "response"; status: number };
export class YoutubeChatWriteError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
export function youtubeChatAcknowledged(
  operation: YoutubeChatWrite,
): AutomationPlatformResult {
  return operation.type === "send"
    ? { ok: true, message_id: null, details_available: false }
    : { acknowledged: true, details_available: false };
}
export function youtubeChatWriteFailure(
  operation: YoutubeChatWrite,
  state: YoutubeChatDispatch,
  error: unknown,
): AutomationPlatformResult {
  if (state.phase === "response" && state.status >= 200 && state.status < 300)
    return youtubeChatAcknowledged(operation);
  const rejected =
    state.phase === "response" && state.status >= 400 && state.status < 500;
  if (state.phase !== "idle" && !rejected)
    throw new YoutubeChatWriteError(
      "unknown",
      "YouTube did not confirm the chat or poll change. Check the selected broadcast before trying again.",
    );
  throw new YoutubeChatWriteError(
    "failure",
    error instanceof Error
      ? error.message
      : "YouTube chat or poll change could not be prepared.",
  );
}
export async function executeYoutubeMessage(
  account: AccountConnection,
  chatId: string | undefined,
  text: string,
  request: AccountRequest,
): Promise<AutomationPlatformResult> {
  if (
    !account.accountId ||
    account.provider !== "youtube" ||
    account.status !== "connected"
  )
    throw new Error("Connect YouTube in Connections first.");
  if (
    !account.scopes.some((scope) =>
      [
        "https://www.googleapis.com/auth/youtube",
        "https://www.googleapis.com/auth/youtube.force-ssl",
      ].includes(scope),
    )
  )
    throw new Error("Reconnect YouTube to grant chat management access.");
  if (!chatId)
    throw new Error(
      "Select an active YouTube broadcast with live chat in Live first.",
    );
  const invalid = chatTextError("youtube", text);
  if (invalid) throw new Error(invalid);
  const messageId = await liveProviders.youtube.send(
    { accountId: account.accountId, channelId: chatId, request },
    text,
  );
  return { ok: true, message_id: messageId, details_available: true };
}

/** Resolve an explicit owned broadcast before sender selection or durable preparation. */
export async function resolveYoutubeMessageTarget(
  accountId: string,
  broadcastId: string | undefined,
  selected: { broadcastId?: string; chatId?: string },
  request: AccountRequest,
): Promise<{ broadcastId: string; chatId: string }> {
  if (!broadcastId) {
    if (!selected.broadcastId || !selected.chatId)
      throw new YoutubeChatWriteError(
        "failure",
        "Select an active YouTube broadcast with live chat in Live first.",
      );
    return { broadcastId: selected.broadcastId, chatId: selected.chatId };
  }
  const response = decodeProvider(
    MessageBroadcasts,
    await request(
      url(`${youtube}/liveBroadcasts`, {
        part: "id,snippet,status",
        id: broadcastId,
        fields:
          "nextPageToken,items(id,snippet(channelId,liveChatId),status(lifeCycleStatus))",
      }),
    ),
  );
  const item = response.items[0];
  if (
    response.nextPageToken !== undefined ||
    response.items.length !== 1 ||
    item?.id !== broadcastId ||
    item.snippet.channelId !== accountId ||
    item.status.lifeCycleStatus !== "live" ||
    !item.snippet.liveChatId
  )
    throw new YoutubeChatWriteError(
      "failure",
      "Choose an exact live broadcast owned by the connected YouTube channel with chat enabled.",
    );
  return { broadcastId: item.id, chatId: item.snippet.liveChatId };
}
const MessageBroadcasts = Schema.Struct({
  nextPageToken: Schema.optional(YoutubeModerationIdentitySchema),
  items: Schema.Array(
    Schema.Struct({
      id: YoutubeModerationIdentitySchema,
      snippet: Schema.Struct({
        channelId: YoutubeModerationIdentitySchema,
        liveChatId: Schema.optional(YoutubeModerationIdentitySchema),
      }),
      status: Schema.Struct({ lifeCycleStatus: Schema.String }),
    }),
  ).check(Schema.isMaxLength(2)),
});

export function prepareYoutubeMessage(
  operation: Extract<YoutubeChatWrite, { type: "send" }>,
  accountId: string,
  target: { broadcastId: string; chatId: string },
  botId?: string,
): YoutubeChatSendPlan {
  try {
    return Object.freeze(
      Schema.decodeUnknownSync(YoutubeChatSendPlanSchema)({
        kind: "youtube-chat-send",
        account_id: accountId,
        sender: operation.youtubeSender ?? "user",
        fallback: operation.youtubeFallback ?? false,
        ...(botId ? { bot_account_id: botId } : {}),
        text: operation.text,
        broadcast_id: target.broadcastId,
        live_chat_id: target.chatId,
      }),
    );
  } catch {
    throw new YoutubeChatWriteError(
      "failure",
      "Connect a YouTube bot with chat management access or enable broadcaster fallback.",
    );
  }
}
