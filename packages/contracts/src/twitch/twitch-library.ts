import * as Schema from "effect/Schema";
import { TwitchStreamGameId } from "./twitch-followed-streams";
const string = (n: number) => Schema.String.check(Schema.isMaxLength(n));
const id = string(64).check(Schema.isPattern(/^[1-9]\d*$/));
const count = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
const cursor = string(2000);
const page = { cursor };
const video = Schema.Struct({
  id,
  user_id: id,
  stream_id: string(64),
  user_login: string(100),
  user_name: string(200),
  title: string(500),
  description: Schema.optional(string(10000)),
  viewable: Schema.optional(string(32)),
  created_at: string(50),
  published_at: string(50),
  url: string(500),
  thumbnail_url: string(700),
  view_count: count,
  language: string(30),
  type: Schema.Literals(["upload", "archive", "highlight"]),
  duration: string(50),
  muted_segments: Schema.NullOr(
    Schema.Array(Schema.Struct({ offset: count, duration: count })).check(
      Schema.isMaxLength(12),
    ),
  ),
});
const follower = Schema.Struct({
  user_id: id,
  user_login: string(100),
  user_name: string(200),
  followed_at: string(50),
});
const term = Schema.Struct({
  id: string(200),
  text: string(500),
  created_at: string(50),
  updated_at: string(50),
});
const chat = Schema.Struct({
  broadcaster_id: id,
  follower_mode: Schema.Boolean,
  follower_mode_duration: Schema.NullOr(count),
  subscriber_mode: Schema.Boolean,
  slow_mode: Schema.Boolean,
  slow_mode_wait_time: Schema.NullOr(count),
  emote_mode: Schema.Boolean,
  unique_chat_mode: Schema.Boolean,
});
const ban = Schema.Struct({ user_id: id, expires_at: string(50) });
// Uploads may have no stream or publication timestamp. The guest contract
// uses empty strings for absent IDs and times, like an empty cursor.
const wireVideos = Schema.Array(
  Schema.Struct({
    ...video.fields,
    stream_id: Schema.NullOr(video.fields.stream_id),
    published_at: Schema.NullOr(video.fields.published_at),
  }),
).check(Schema.isMaxLength(8));
const videos = Schema.Array(video).check(Schema.isMaxLength(8));
const followers = Schema.Array(follower).check(Schema.isMaxLength(40));
const terms = Schema.Array(term).check(Schema.isMaxLength(20));
const wireTerms = Schema.Array(
  Schema.Struct({ ...term.fields, broadcaster_id: id }),
).check(Schema.isMaxLength(20));
const pagination = Schema.Struct({ cursor: Schema.optional(cursor) });
export const TwitchLibraryResponse = {
  "twitch-channel-get": Schema.Struct({
    data: Schema.Array(
      Schema.Struct({
        broadcaster_id: id,
        game_id: TwitchStreamGameId,
        game_name: string(2000),
        broadcaster_language: string(32),
      }),
    ).check(Schema.isMaxLength(1)),
  }),
  "twitch-videos-get": Schema.Struct({ data: wireVideos, pagination }),
  "twitch-followers-get": Schema.Struct({
    data: followers,
    total: count,
    pagination,
  }),
  "twitch-blocked-terms-get": Schema.Struct({ data: wireTerms, pagination }),
  "twitch-chat-settings-get": Schema.Struct({ data: Schema.Tuple([chat]) }),
  "twitch-ban-status-get": Schema.Struct({
    data: Schema.Array(ban).check(Schema.isMaxLength(1)),
  }),
};
export const TwitchLibraryResult = {
  "twitch-channel-get": Schema.Struct({
    gameId: TwitchStreamGameId,
    game: string(2000),
    language: string(32),
  }),
  "twitch-videos-get": Schema.Struct({ videos, ...page }),
  "twitch-followers-get": Schema.Struct({ followers, total: count, ...page }),
  "twitch-blocked-terms-get": Schema.Struct({ terms, ...page }),
  "twitch-chat-settings-get": chat,
  "twitch-ban-status-get": Schema.Struct({
    user_id: id,
    banned: Schema.Boolean,
    expires_at: string(50),
  }),
};
export const twitchLibraryExamples = {
  "twitch-videos-get": {
    videos: [
      {
        id: "42",
        user_id: "123",
        stream_id: "10",
        user_login: "creator",
        user_name: "Creator",
        title: "Preview",
        created_at: "2026-01-01T00:00:00Z",
        published_at: "2026-01-01T00:00:00Z",
        url: "https://www.twitch.tv/videos/42",
        thumbnail_url: "",
        view_count: 42,
        language: "en",
        type: "archive",
        duration: "1h",
        muted_segments: null,
      },
    ],
    cursor: "",
  },
  "twitch-followers-get": {
    followers: [
      {
        user_id: "42",
        user_login: "viewer",
        user_name: "Viewer",
        followed_at: "2026-01-01T00:00:00Z",
      },
    ],
    total: 1,
    cursor: "",
  },
  "twitch-blocked-terms-get": {
    terms: [
      {
        id: "example",
        text: "example",
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      },
    ],
    cursor: "",
  },
  "twitch-channel-get": { gameId: "509660", game: "Art", language: "en" },
  "twitch-chat-settings-get": {
    broadcaster_id: "123",
    follower_mode: false,
    follower_mode_duration: null,
    subscriber_mode: false,
    slow_mode: false,
    slow_mode_wait_time: null,
    emote_mode: false,
    unique_chat_mode: false,
  },
  "twitch-ban-status-get": { user_id: "42", banned: false, expires_at: "" },
};
