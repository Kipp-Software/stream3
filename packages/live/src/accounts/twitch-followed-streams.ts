import * as Schema from "effect/Schema";
import {
  TwitchStreamsResponseSchema,
  twitchStreamPageSize,
  twitchStreamSelectionError,
  type AccountConnection,
  type AutomationPlatformOperation,
  type AutomationPlatformResult,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";

type StreamLookup = Extract<
  AutomationPlatformOperation,
  { type: "followed-streams-get" | "twitch-streams-get" }
>;
export class TwitchStreamsError extends RequestError {
  readonly outcome = "failure" as const;
}
export function twitchStreamsFailure(error: unknown): never {
  if (error instanceof TwitchStreamsError) throw error;
  throw new TwitchStreamsError(
    "Could not read Twitch streams. Check the connected account and provider response.",
  );
}
const decodePage = Schema.decodeUnknownSync(TwitchStreamsResponseSchema);

/** Issue a single bounded read in the existing Twitch account session. */
export async function executeTwitchStreams(
  account: AccountConnection,
  operation: StreamLookup,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
): Promise<AutomationPlatformResult> {
  if (!account.accountId) throw new TwitchStreamsError("Connect Twitch first.");
  const query = new URLSearchParams();
  let path = "streams";
  const followed = operation.type === "followed-streams-get";
  if (followed) {
    if (!account.scopes.includes("user:read:follows"))
      throw new TwitchStreamsError(
        "Connect Twitch with user:read:follows permission.",
      );
    path = "streams/followed";
    query.set("user_id", account.accountId);
  } else {
    const problem = twitchStreamSelectionError(operation, "dispatch");
    if (problem) throw new TwitchStreamsError(problem, 422);
    query.set(operation.by === "user" ? "user_id" : "game_id", operation.query);
    if (operation.language)
      query.set("language", operation.language.toLowerCase());
  }
  const single = !followed && operation.by === "user";
  query.set("first", single ? "1" : String(twitchStreamPageSize));
  if (operation.cursor) query.set("after", operation.cursor);
  check();
  const payload = await request(`https://api.twitch.tv/helix/${path}?${query}`);
  check();
  const { data, pagination } = decodePage(payload);
  if (!followed) {
    const mismatched = single
      ? data.length > 1 || data.some((row) => row.user_id !== operation.query)
      : data.some(
          (row) =>
            row.game_id !== operation.query ||
            (operation.language &&
              row.language.toLowerCase() !== operation.language.toLowerCase()),
        );
    if (mismatched)
      throw new TwitchStreamsError(
        "Twitch returned a stream outside the requested selection.",
      );
  }
  return {
    streams: data.map((row) => ({
      userId: row.user_id,
      userName: row.user_login,
      user: row.user_name,
      title: row.title,
      gameId: row.game_id,
      game: row.game_name,
      viewerCount: row.viewer_count,
      startedAt: row.started_at,
      language: row.language,
      thumbnailUrl: row.thumbnail_url,
      isMature: row.is_mature,
    })),
    cursor: single ? "" : (pagination.cursor ?? ""),
  };
}
