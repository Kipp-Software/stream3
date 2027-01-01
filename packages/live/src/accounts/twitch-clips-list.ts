import {
  TwitchClipsOperationSchema,
  TwitchClipsResponseSchema,
  type AccountConnection,
  type AutomationPlatformResult,
} from "@stream3/contracts";
import * as Schema from "effect/Schema";
import { RequestError } from "@stream3/workflows/errors";
export class TwitchClipsError extends RequestError {
  readonly outcome = "failure" as const;
}
export function clipsFailure(error: unknown): never {
  if (error instanceof TwitchClipsError) throw error;
  throw new TwitchClipsError(
    "Could not read Twitch clips. Check the account and provider response.",
  );
}
export async function executeTwitchClips(
  account: AccountConnection,
  input: typeof TwitchClipsOperationSchema.Type,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
): Promise<AutomationPlatformResult> {
  const operation = Schema.decodeUnknownSync(TwitchClipsOperationSchema)(input);
  if (!account.accountId)
    throw new TwitchClipsError("Connect a Twitch account before reading clips");
  const query = new URLSearchParams();
  if (operation.query.kind === "ids")
    for (const id of new Set(operation.query.ids)) query.append("id", id);
  else {
    query.set(
      operation.query.kind === "broadcaster" ? "broadcaster_id" : "game_id",
      operation.query.id,
    );
    query.set("first", String(operation.limit));
    if (operation.cursor) query.set("after", operation.cursor);
    if (operation.startedAt) query.set("started_at", operation.startedAt);
    if (operation.endedAt) query.set("ended_at", operation.endedAt);
  }
  check();
  const payload = await request(`https://api.twitch.tv/helix/clips?${query}`);
  check();
  const response = Schema.decodeUnknownSync(TwitchClipsResponseSchema)(payload);
  if (response.data.length > operation.limit && operation.query.kind !== "ids")
    throw new TwitchClipsError("Twitch returned more clips than requested");
  for (const clip of response.data)
    if (
      (operation.query.kind === "broadcaster" &&
        clip.broadcaster_id !== operation.query.id) ||
      (operation.query.kind === "game" &&
        clip.game_id !== operation.query.id) ||
      (operation.query.kind === "ids" && !operation.query.ids.includes(clip.id))
    )
      throw new TwitchClipsError(
        "Twitch returned clips outside the requested filter",
      );
  return {
    clips: response.data.map((clip) => ({
      id: clip.id,
      url: clip.url,
      embedUrl: clip.embed_url,
      broadcasterId: clip.broadcaster_id,
      ...(clip.broadcaster_name !== undefined
        ? { broadcasterName: clip.broadcaster_name }
        : {}),
      ...(clip.video_id !== undefined ? { videoId: clip.video_id } : {}),
      ...(clip.vod_offset !== undefined ? { vodOffset: clip.vod_offset } : {}),
      title: clip.title,
      creator: clip.creator_name,
      ...(clip.creator_id ? { creatorId: clip.creator_id } : {}),
      thumbnailUrl: clip.thumbnail_url,
      createdAt: clip.created_at,
      duration: clip.duration,
      viewCount: clip.view_count,
      gameId: clip.game_id,
      language: clip.language,
      featured: clip.is_featured,
    })),
    cursor: response.pagination.cursor ?? "",
  };
}
