import * as Schema from "effect/Schema";
const text = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const id = Schema.String.check(Schema.isPattern(/^[a-zA-Z0-9_-]{1,100}$/));
const date = Schema.String.check(
  Schema.isMaxLength(40),
  Schema.makeFilter(
    (value) =>
      value === "" ||
      (/^\d{4}-\d\d-\d\dT/.test(value) && Number.isFinite(Date.parse(value))) ||
      "Use an RFC3339 timestamp",
  ),
);
export const TwitchClipsQuerySchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("broadcaster"), id }),
  Schema.Struct({ kind: Schema.Literal("game"), id }),
  Schema.Struct({
    kind: Schema.Literal("ids"),
    ids: Schema.Array(id).check(Schema.isMinLength(1), Schema.isMaxLength(20)),
  }),
]);
export const TwitchClipsOperationSchema = Schema.Struct({
  type: Schema.Literal("clips-get"),
  provider: Schema.Literal("twitch"),
  query: TwitchClipsQuerySchema,
  cursor: text(2000),
  limit: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 20 })),
  startedAt: date,
  endedAt: date,
}).check(
  Schema.makeFilter(
    (value) =>
      value.query.kind !== "ids" ||
      (!value.cursor && !value.startedAt && !value.endedAt) ||
      "Clip ID lookup does not accept dates or pagination",
  ),
  Schema.makeFilter(
    (value) =>
      !value.startedAt ||
      !value.endedAt ||
      Date.parse(value.startedAt) < Date.parse(value.endedAt) ||
      "Clip start must precede end",
  ),
);
const offset = Schema.NullOr(
  Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
);
export const TwitchClipSchema = Schema.Struct({
  id,
  url: text(2000),
  embedUrl: text(2000),
  broadcasterId: text(100),
  broadcasterName: Schema.optional(text(100)),
  videoId: Schema.optional(text(100)),
  vodOffset: Schema.optional(offset),
  title: text(500),
  creator: text(100),
  creatorId: Schema.optional(text(100)),
  thumbnailUrl: text(2000),
  createdAt: text(40),
  duration: Schema.Number.check(Schema.isGreaterThanOrEqualTo(0)),
  viewCount: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  gameId: text(100),
  language: text(40),
  featured: Schema.Boolean,
});
export const TwitchClipsResultSchema = Schema.Struct({
  clips: Schema.Array(TwitchClipSchema).check(Schema.isMaxLength(20)),
  cursor: text(2000),
});
export const TwitchClipsResponseSchema = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      id,
      url: text(2000),
      embed_url: text(2000),
      broadcaster_id: text(100),
      broadcaster_name: Schema.optional(text(100)),
      video_id: Schema.optional(text(100)),
      vod_offset: Schema.optional(offset),
      title: text(500),
      creator_name: text(100),
      creator_id: Schema.optional(text(100)),
      thumbnail_url: text(2000),
      created_at: text(40),
      duration: Schema.Number.check(Schema.isGreaterThanOrEqualTo(0)),
      view_count: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
      game_id: text(100),
      language: text(40),
      is_featured: Schema.Boolean,
    }),
  ).check(Schema.isMaxLength(20)),
  pagination: Schema.Struct({ cursor: Schema.optional(text(2000)) }),
});
export const twitchClipsExample = {
  clips: [
    {
      id: "ExampleClip",
      url: "https://clips.twitch.tv/ExampleClip",
      embedUrl: "https://clips.twitch.tv/embed?clip=ExampleClip",
      broadcasterId: "123",
      broadcasterName: "Owner",
      videoId: "789",
      vodOffset: 0,
      title: "Highlight",
      creator: "Creator",
      creatorId: "456",
      thumbnailUrl: "https://example.com/thumb.jpg",
      createdAt: "2026-01-01T00:00:00Z",
      duration: 30,
      viewCount: 100,
      gameId: "1",
      language: "en",
      featured: false,
    },
  ],
  cursor: "",
};
