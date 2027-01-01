import { lookupYoutubeChannel } from "./viewer-target.ts";
import * as Schema from "effect/Schema";
import {
  youtubeModerationBroadcastLimit,
  YoutubeModerationIdentitySchema,
  type AccountConnection,
  type AutomationMutationProgress,
  type AutomationPlatformOperation,
  type AutomationPlatformResult,
} from "@stream3/contracts";
import { decodeProvider } from "@stream3/providers/accounts";
import { OperationError } from "@stream3/workflows/errors";
import {
  liveProviders,
  youtube,
  url,
  type AccountRequest,
} from "./provider-live.ts";

export type YoutubeModeration = Extract<
  AutomationPlatformOperation,
  { type: "moderate"; provider: "youtube" }
>;
export type YoutubeModerationDispatch =
  | { phase: "idle" }
  | { phase: "dispatched" }
  | { phase: "response"; status: number };
type Target = { broadcastId: string; chatId: string };
export type YoutubeModerationExecution = {
  userId?: string;
  current: number;
  targets: (Target & { state: YoutubeModerationDispatch; banId?: string })[];
};
export const youtubeModerationExecution = (): YoutubeModerationExecution => ({
  current: -1,
  targets: [],
});
export class YoutubeModerationError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
    readonly progress?: AutomationMutationProgress,
  ) {
    super(outcome, message);
  }
}
const acknowledged = (state: YoutubeModerationDispatch) =>
  state.phase === "response" && state.status >= 200 && state.status < 300;
function progress(
  execution: YoutubeModerationExecution,
): AutomationMutationProgress {
  let acknowledged_count = 0,
    rejected_count = 0,
    uncertain_count = 0,
    unattempted_count = 0;
  for (const target of execution.targets) {
    if (acknowledged(target.state)) acknowledged_count++;
    else if (target.state.phase === "idle") unattempted_count++;
    else if (
      target.state.phase === "response" &&
      target.state.status >= 400 &&
      target.state.status < 500
    )
      rejected_count++;
    else uncertain_count++;
  }
  return {
    selected_count: execution.targets.length,
    acknowledged_count,
    rejected_count,
    uncertain_count,
    unattempted_count,
  };
}
function result(
  operation: YoutubeModeration,
  execution: YoutubeModerationExecution,
): AutomationPlatformResult {
  const targets = execution.targets;
  return {
    confirmed: true,
    acknowledged: true,
    user_id: execution.userId!,
    details_available: targets.every((target) => target.banId !== undefined),
    ...(targets.length === 1 && targets[0].banId
      ? { ban_id: targets[0].banId }
      : {}),
    ...(operation.broadcast?.type === "all" ||
    operation.broadcast?.type === "broadcast"
      ? {
          selected_count: targets.length,
          acknowledged_count: targets.length,
          broadcasts: targets.map((target) => ({
            broadcast_id: target.broadcastId,
            chat_id: target.chatId,
            acknowledged: true,
            details_available: target.banId !== undefined,
            ...(target.banId ? { ban_id: target.banId } : {}),
          })),
        }
      : {}),
  };
}
/** The observed HTTP states survive body loss, cancellation and known-401 refresh. */
export function youtubeModerationFailure(
  operation: YoutubeModeration,
  execution: YoutubeModerationExecution,
  error: unknown,
): AutomationPlatformResult {
  if (
    execution.targets.length > 0 &&
    execution.targets.every((target) => acknowledged(target.state))
  )
    return result(operation, execution);
  if (error instanceof YoutubeModerationError && error.progress) throw error;
  const counts = progress(execution);
  const target = execution.targets[execution.current];
  const detail =
    error instanceof Error
      ? error.message.slice(0, 500)
      : "YouTube moderation could not be prepared.";
  throw new YoutubeModerationError(
    counts.uncertain_count ? "unknown" : "failure",
    execution.targets.length
      ? `Selected ${counts.selected_count}; acknowledged ${counts.acknowledged_count}; rejected ${counts.rejected_count}; uncertain ${counts.uncertain_count}; unattempted ${counts.unattempted_count}. ${target?.broadcastId ? `Broadcast ${target.broadcastId}. ` : ""}${detail} Check YouTube before retrying; acknowledged targets are not rolled back.`
      : detail,
    execution.targets.length ? counts : undefined,
  );
}
const id = YoutubeModerationIdentitySchema;
const Broadcasts = Schema.Struct({
  nextPageToken: Schema.optional(id),
  items: Schema.Array(
    Schema.Struct({
      id,
      snippet: Schema.Struct({
        channelId: id,
        liveChatId: Schema.optional(id),
      }),
      status: Schema.Struct({
        lifeCycleStatus: Schema.String.check(Schema.isMaxLength(100)),
      }),
    }),
  ).check(Schema.isMaxLength(50)),
});
async function targets(
  accountId: string,
  operation: YoutubeModeration,
  selected: Target | undefined,
  request: AccountRequest,
): Promise<Target[]> {
  const broadcast = operation.broadcast;
  if (!broadcast || broadcast.type === "selected") {
    if (!selected)
      throw new Error(
        "Select an active YouTube broadcast with live chat in Live first.",
      );
    return [selected];
  }
  const selectedTargets: Target[] = [];
  const ids = new Set<string>(),
    chats = new Set<string>(),
    tokens = new Set<string>();
  let pageToken: string | undefined;
  for (let page = 0; page < youtubeModerationBroadcastLimit; page++) {
    const response = decodeProvider(
      Broadcasts,
      await request(
        url(`${youtube}/liveBroadcasts`, {
          part: "id,snippet,status",
          ...(broadcast.type === "broadcast"
            ? { id: broadcast.broadcastId }
            : {
                broadcastStatus: "active",
                broadcastType: "all",
                maxResults: "50",
              }),
          fields:
            "nextPageToken,items(id,snippet(channelId,liveChatId),status(lifeCycleStatus))",
          ...(pageToken ? { pageToken } : {}),
        }),
      ),
    );
    if (
      broadcast.type === "broadcast" &&
      (response.nextPageToken ||
        response.items.length !== 1 ||
        response.items[0].id !== broadcast.broadcastId)
    )
      throw new Error("YouTube did not return the exact requested broadcast.");
    for (const item of response.items) {
      if (item.snippet.channelId !== accountId)
        throw new Error(
          "YouTube returned a broadcast owned by another channel.",
        );
      if (item.status.lifeCycleStatus !== "live" || !item.snippet.liveChatId)
        throw new Error(
          "Every selected YouTube broadcast must be live with chat enabled. Refresh the broadcast selection.",
        );
      if (ids.has(item.id) || chats.has(item.snippet.liveChatId))
        throw new Error(
          "YouTube returned duplicate broadcast or chat identities.",
        );
      ids.add(item.id);
      chats.add(item.snippet.liveChatId);
      selectedTargets.push({
        broadcastId: item.id,
        chatId: item.snippet.liveChatId,
      });
      if (selectedTargets.length > youtubeModerationBroadcastLimit)
        throw new Error(
          `Moderation supports at most ${youtubeModerationBroadcastLimit} active broadcasts per action. Select one broadcast instead.`,
        );
    }
    if (!response.nextPageToken) {
      if (!selectedTargets.length)
        throw new Error(
          "No active YouTube broadcasts with live chat are available.",
        );
      return selectedTargets.sort((a, b) =>
        a.broadcastId < b.broadcastId
          ? -1
          : a.broadcastId > b.broadcastId
            ? 1
            : 0,
      );
    }
    if (tokens.has(response.nextPageToken))
      throw new Error(
        "YouTube repeated a broadcast page token. No moderation was sent.",
      );
    tokens.add(response.nextPageToken);
    pageToken = response.nextPageToken;
  }
  throw new Error(
    "YouTube broadcast discovery exceeded its page limit. Select one broadcast instead.",
  );
}
async function resolveUser(
  operation: YoutubeModeration,
  request: AccountRequest,
): Promise<string> {
  if (operation.userId !== undefined) return operation.userId;
  return lookupYoutubeChannel(
    operation.lookup === "username" ? "username" : "handle",
    operation.userLogin!,
    request,
  );
}
/** Resolve once, capture the complete target set, then issue ordered writes without replay. */
export async function executeYoutubeModeration(
  account: AccountConnection,
  operation: YoutubeModeration,
  chatId: string | undefined,
  request: AccountRequest,
  options: {
    selectedBroadcastId?: string;
    execution?: YoutubeModerationExecution;
    check?: () => void;
  } = {},
): Promise<AutomationPlatformResult> {
  const execution = options.execution ?? youtubeModerationExecution();
  const check = options.check ?? (() => {});
  try {
    if (
      account.provider !== "youtube" ||
      account.status !== "connected" ||
      !account.accountId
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
      throw new Error("Reconnect YouTube to grant moderation access.");
    check();
    execution.userId = await resolveUser(operation, request);
    if (execution.userId === account.accountId)
      throw new Error("You cannot moderate your own account.");
    const selected = await targets(
      account.accountId,
      operation,
      chatId
        ? { broadcastId: options.selectedBroadcastId ?? "", chatId }
        : undefined,
      request,
    );
    check();
    execution.targets = selected.map((target) => ({
      ...target,
      state: { phase: "idle" },
    }));
    for (const [index, target] of execution.targets.entries()) {
      execution.current = index;
      check();
      if (!options.execution) target.state = { phase: "dispatched" };
      try {
        target.banId = await liveProviders.youtube.ban(
          {
            accountId: account.accountId,
            channelId: target.chatId,
            videoId: target.broadcastId,
            request,
          },
          execution.userId,
          operation.action === "timeout" ? operation.duration : undefined,
        );
        if (!options.execution)
          target.state = { phase: "response", status: 200 };
      } catch (error) {
        if (!acknowledged(target.state))
          return youtubeModerationFailure(operation, execution, error);
      }
      if (!acknowledged(target.state))
        throw new Error("YouTube did not acknowledge moderation.");
    }
    return result(operation, execution);
  } catch (error) {
    return youtubeModerationFailure(operation, execution, error);
  }
}
