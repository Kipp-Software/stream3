import * as Schema from "effect/Schema";
import type {
  AccountConnection,
  AudienceCatalog,
  AutomationPlatformOperation,
  AutomationPlatformResult,
} from "@stream3/contracts";
import {
  decodeYoutubePoll,
  YoutubePollPayloadError,
} from "@stream3/providers/youtube-poll-events";
import { decodeProvider, ProviderError } from "@stream3/providers/accounts";
type Request = (url: string, init?: RequestInit) => Promise<unknown>;
const text = Schema.String.check(Schema.isMaxLength(2000));
const endpoint = (path: string, query: Record<string, string>) =>
  `https://www.googleapis.com/youtube/v3/liveChat/${path}?${new URLSearchParams(query)}`;
function ready(account: AccountConnection, chatId: string | undefined) {
  if (account.provider !== "youtube" || account.status !== "connected")
    throw Error("Connect YouTube to manage polls.");
  if (!chatId)
    throw Error(
      "YouTube polls need an active broadcast with live chat enabled. Select your broadcast in Live first.",
    );
  return chatId;
}
function pollRequest(request: Request): Request {
  return async (url, init) => {
    try {
      return await request(url, init);
    } catch (error) {
      if (error instanceof ProviderError) {
        if (
          ["liveChatDisabled", "liveChatEnded", "liveChatNotFound"].includes(
            error.reason,
          )
        )
          throw Error(
            "YouTube polls need an active broadcast with live chat enabled. Select an active broadcast in Live.",
          );
        if (error.reason === "preconditionCheckFailed")
          throw Error(
            "YouTube already has an active poll. End it before starting another.",
          );
        if (error.status === 403 && error.reason === "forbidden")
          throw Error(
            "YouTube denied poll access. Connect the account that owns this broadcast and grant YouTube management access.",
          );
      }
      throw error;
    }
  };
}
const canManage = (account: AccountConnection) =>
  account.scopes.some((scope) =>
    [
      "https://www.googleapis.com/auth/youtube",
      "https://www.googleapis.com/auth/youtube.force-ssl",
    ].includes(scope),
  );
function project(value: unknown, chatId: string) {
  const poll = decodeYoutubePoll(value);
  if (poll.payload.snippet.liveChatId !== chatId)
    throw Error("YouTube returned a poll for another live chat.");
  if (
    poll.status === undefined ||
    poll.question === undefined ||
    poll.options === undefined ||
    poll.options.some((option) => option.text === undefined)
  )
    throw new YoutubePollPayloadError();
  return {
    id: poll.payload.id,
    title: poll.question,
    status: poll.status.toUpperCase(),
    choices: poll.options.map((option, index) => ({
      id: String(index),
      title: option.text!,
      votes: option.votes ?? null,
    })),
  };
}
/** One on-demand snapshot, not a second chat intake or polling loop. */
export async function readYoutubePolls(
  account: AccountConnection,
  target: string | undefined,
  providerRequest: Request,
): Promise<AudienceCatalog> {
  const request = pollRequest(providerRequest);
  const chatId = ready(account, target);
  const response = decodeProvider(
    Schema.Struct({
      activePollItem: Schema.optional(Schema.Unknown),
      offlineAt: Schema.optional(text),
    }),
    await request(
      endpoint("messages", {
        liveChatId: chatId,
        part: "id,snippet",
        maxResults: "200",
        fields: "activePollItem,offlineAt",
      }),
    ),
  );
  if (response.offlineAt)
    throw Error(
      "This YouTube broadcast has ended. Select an active broadcast in Live to manage polls.",
    );
  return {
    provider: "youtube",
    section: "polls",
    canManage: canManage(account),
    data: response.activePollItem
      ? [project(response.activePollItem, chatId)]
      : [],
  };
}
export async function executeYoutubePoll(
  account: AccountConnection,
  op: Extract<
    AutomationPlatformOperation,
    { provider: "youtube"; type: "poll-create" | "poll-end" }
  >,
  target: string | undefined,
  providerRequest: Request,
): Promise<AutomationPlatformResult> {
  const request = pollRequest(providerRequest);
  const chatId = ready(account, target);
  if (!canManage(account))
    throw Error("Reconnect YouTube to grant poll management access.");
  if (op.type === "poll-end") {
    const current = await readYoutubePolls(account, chatId, request);
    if (
      current.section !== "polls" ||
      !current.data.some(
        (poll) => poll.id === op.pollId && poll.status === "ACTIVE",
      )
    )
      throw Error(
        "This poll is no longer active in the selected YouTube broadcast.",
      );
  }
  const response = await request(
    op.type === "poll-create"
      ? endpoint("messages", { part: "snippet" })
      : endpoint("messages/transition", {
          id: op.pollId,
          status: "closed",
          part: "snippet",
        }),
    {
      method: "POST",
      ...(op.type === "poll-create"
        ? {
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              snippet: {
                liveChatId: chatId,
                type: "pollEvent",
                pollDetails: {
                  metadata: {
                    questionText: op.title,
                    options: op.choices.map((optionText) => ({ optionText })),
                  },
                },
              },
            }),
          }
        : {}),
    },
  );
  const poll = project(response, chatId);
  if (
    poll.status !== (op.type === "poll-create" ? "ACTIVE" : "CLOSED") ||
    (op.type === "poll-end" && poll.id !== op.pollId)
  )
    throw Error(
      "YouTube did not confirm this poll change. Check YouTube before retrying.",
    );
  return {
    acknowledged: true,
    details_available: true,
    poll_id: poll.id,
    title: poll.title,
    status: poll.status.toLowerCase(),
  };
}
