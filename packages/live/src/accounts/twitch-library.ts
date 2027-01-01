import * as Schema from "effect/Schema";
import {
  TwitchLibraryResponse,
  type AccountConnection,
  type AutomationPlatformOperation,
  type AutomationPlatformResult,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";
type Read = Extract<
  AutomationPlatformOperation,
  { type: keyof typeof TwitchLibraryResponse }
>;
export class TwitchLibraryError extends RequestError {
  readonly outcome = "failure" as const;
}
export function twitchLibraryFailure(error: unknown): never {
  if (error instanceof TwitchLibraryError) throw error;
  throw new TwitchLibraryError(
    "Twitch lookup failed. Check the connected account, permissions and requested IDs.",
  );
}
function target(id: string) {
  if (!/^[1-9]\d{0,63}$/.test(id))
    throw new TwitchLibraryError("Enter a numeric Twitch account ID.", 422);
  return id;
}
export async function readTwitchLibrary(
  account: AccountConnection,
  op: Read,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
): Promise<AutomationPlatformResult> {
  if (!account.accountId) throw new TwitchLibraryError("Connect Twitch first.");
  const read = async (path: string, params: Record<string, string>) => {
    const query = new URLSearchParams(params);
    if ("cursor" in op && op.cursor) query.set("after", op.cursor);
    check();
    const data = await request(
      "https://api.twitch.tv/helix/" + path + "?" + query,
    );
    check();
    return data;
  };
  const broadcaster_id = account.accountId;
  if ("accountId" in op && op.accountId !== broadcaster_id)
    throw new TwitchLibraryError(
      "The connected Twitch account changed. Review the selected channel.",
    );
  switch (op.type) {
    case "twitch-videos-get": {
      const page = Schema.decodeUnknownSync(TwitchLibraryResponse[op.type])(
        await read("videos", {
          user_id: target(op.userId),
          first: "8",
          type: op.kind,
          period: op.period,
          sort: op.sort,
        }),
      );
      if (page.data.some((v) => v.user_id !== op.userId))
        throw new TwitchLibraryError(
          "Twitch returned a video from another account.",
        );
      return {
        videos: page.data.map((v) => ({
          ...v,
          stream_id: v.stream_id ?? "",
          published_at: v.published_at ?? "",
          muted_segments: v.muted_segments?.map((x) => ({ ...x })) ?? null,
        })),
        cursor: page.pagination.cursor ?? "",
      };
    }
    case "twitch-followers-get": {
      const page = Schema.decodeUnknownSync(TwitchLibraryResponse[op.type])(
        await read("channels/followers", { broadcaster_id, first: "40" }),
      );
      if (!op.cursor && page.total > 0 && !page.data.length)
        throw new TwitchLibraryError(
          "Twitch did not return the authorized follower list.",
        );
      return {
        followers: [...page.data],
        total: page.total,
        cursor: page.pagination.cursor ?? "",
      };
    }
    case "twitch-blocked-terms-get": {
      const page = Schema.decodeUnknownSync(TwitchLibraryResponse[op.type])(
        await read("moderation/blocked_terms", {
          broadcaster_id,
          moderator_id: broadcaster_id,
          first: "20",
        }),
      );
      if (page.data.some((term) => term.broadcaster_id !== broadcaster_id))
        throw new TwitchLibraryError(
          "Twitch returned blocked terms for a different channel.",
        );
      return {
        terms: page.data.map(({ id, text, created_at, updated_at }) => ({
          id,
          text,
          created_at,
          updated_at,
        })),
        cursor: page.pagination.cursor ?? "",
      };
    }
    case "twitch-channel-get": {
      const {
        data: [channel],
      } = Schema.decodeUnknownSync(TwitchLibraryResponse[op.type])(
        await read("channels", { broadcaster_id: target(op.broadcasterId) }),
      );
      if (!channel)
        throw new TwitchLibraryError("This Twitch channel was not found.", 404);
      if (channel.broadcaster_id !== op.broadcasterId)
        throw new TwitchLibraryError(
          "Twitch returned another broadcaster’s channel.",
        );
      return {
        gameId: channel.game_id,
        game: channel.game_name,
        language: channel.broadcaster_language,
      };
    }
    case "twitch-chat-settings-get": {
      const {
        data: [settings],
      } = Schema.decodeUnknownSync(TwitchLibraryResponse[op.type])(
        await read("chat/settings", {
          broadcaster_id: target(op.broadcasterId),
        }),
      );
      if (settings.broadcaster_id !== op.broadcasterId)
        throw new TwitchLibraryError(
          "Twitch returned settings for a different channel.",
        );
      return { ...settings };
    }
    case "twitch-ban-status-get": {
      const {
        data: [entry],
      } = Schema.decodeUnknownSync(TwitchLibraryResponse[op.type])(
        await read("moderation/banned", {
          broadcaster_id,
          user_id: target(op.userId),
        }),
      );
      if (entry && entry.user_id !== op.userId)
        throw new TwitchLibraryError("Twitch returned a different viewer.");
      return {
        user_id: op.userId,
        banned: !!entry,
        expires_at: entry?.expires_at ?? "",
      };
    }
  }
}
