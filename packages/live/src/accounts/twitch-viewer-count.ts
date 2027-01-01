import {
  TwitchViewerCountResultSchema,
  TwitchViewerStreamsSchema,
  type AccountConnection,
  type AutomationPlatformResult,
} from "@stream3/contracts";
import * as Schema from "effect/Schema";
import { RequestError } from "@stream3/workflows/errors";
export class TwitchViewerCountError extends RequestError {
  readonly outcome = "failure" as const;
  constructor(_outcome: "failure" | "unknown", message: string) {
    super(message);
  }
}
export function viewerCountFailure(error: unknown): never {
  if (error instanceof TwitchViewerCountError) throw error;
  throw new TwitchViewerCountError(
    "failure",
    "Could not read the Twitch viewer count. Check the connection and provider response before trying again.",
  );
}
export function projectTwitchViewerCount(
  payload: unknown,
  accountId: string,
): AutomationPlatformResult {
  const { data } = Schema.decodeUnknownSync(TwitchViewerStreamsSchema)(payload);
  const row = data[0];
  if (!row) return { viewerCount: 0 };
  if (row.user_id !== accountId)
    throw new TwitchViewerCountError(
      "failure",
      "Twitch returned a stream for another channel.",
    );
  return Schema.decodeUnknownSync(TwitchViewerCountResultSchema)({
    viewerCount: row.viewer_count,
  });
}
export async function executeTwitchViewerCount(
  account: AccountConnection,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
): Promise<AutomationPlatformResult> {
  if (!account.accountId)
    throw new TwitchViewerCountError(
      "failure",
      "The connected Twitch account identity is unavailable.",
    );
  check();
  const response = await request(
    `https://api.twitch.tv/helix/streams?${new URLSearchParams({ user_id: account.accountId, first: "1" })}`,
  );
  check();
  return projectTwitchViewerCount(response, account.accountId);
}
