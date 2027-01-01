import * as Schema from "effect/Schema";

const text = Schema.String.check(Schema.isMaxLength(2000));
const broadcasterId = Schema.String.check(Schema.isPattern(/^[1-9]\d{0,63}$/));
export const TwitchStreamGameId = Schema.String.check(
  Schema.isPattern(/^\d{0,64}$/),
);
const viewers = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
export const twitchStreamPageSize = 20;

/** Public streams and followed streams share the same bounded result contract. */
export const TwitchStreamsResultSchema = Schema.Struct({
  streams: Schema.Array(
    Schema.Struct({
      userId: broadcasterId,
      userName: text,
      user: text,
      title: text,
      gameId: TwitchStreamGameId,
      game: text,
      viewerCount: viewers,
      startedAt: text,
      language: text,
      thumbnailUrl: text,
      isMature: Schema.Boolean,
    }),
  ).check(Schema.isMaxLength(twitchStreamPageSize)),
  cursor: text,
});
export const TwitchStreamsResponseSchema = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      user_id: broadcasterId,
      user_login: text,
      user_name: text,
      title: text,
      game_id: TwitchStreamGameId,
      game_name: text,
      viewer_count: viewers,
      started_at: text,
      language: text,
      thumbnail_url: text,
      is_mature: Schema.Boolean,
    }),
  ).check(Schema.isMaxLength(twitchStreamPageSize)),
  pagination: Schema.Struct({ cursor: Schema.optional(text) }),
});
export const twitchStreamsExample = {
  streams: [
    {
      userId: "123",
      userName: "creator",
      user: "Creator",
      title: "Live",
      gameId: "509660",
      game: "Art",
      viewerCount: 42,
      startedAt: "2026-01-01T00:00:00Z",
      language: "en",
      thumbnailUrl: "https://example.com/image.jpg",
      isMature: false,
    },
  ],
  cursor: "",
};

type StreamSelection = {
  by: "user" | "game";
  query: string;
  language: string;
  cursor: string;
};
export function twitchStreamSelectionError(
  selection: StreamSelection,
  phase: "authoring" | "dispatch",
) {
  const { by, query, language, cursor } = selection;
  if (!(
    /^[1-9]\d{0,63}$/.test(query) ||
    (phase === "authoring" && query.includes("{{"))
  ))
    return by === "user"
      ? "Enter a numeric Twitch user ID."
      : "Enter a numeric Twitch category ID.";
  if (by === "user" && (language || cursor))
    return "Use language and cursor only for category searches.";
  if (
    language &&
    !/^(?:[a-z]{2}|other)$/i.test(language) &&
    !(phase === "authoring" && language.includes("{{"))
  )
    return "Use a two-letter language code, other, or leave the filter empty.";
}
