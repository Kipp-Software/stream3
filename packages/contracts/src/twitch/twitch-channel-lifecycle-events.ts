import * as Schema from "effect/Schema";
import type { AutomationRuntimeFields } from "../automation/automation-value";
const text = (max: number) =>
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(max));
const count = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
const broadcaster = {
  broadcaster_user_id: text(512),
  broadcaster_user_login: text(100),
  broadcaster_user_name: text(200),
};
export const TwitchFollowWireSchema = Schema.Struct({
  ...broadcaster,
  user_id: text(512),
  user_login: text(100),
  user_name: text(120),
  followed_at: text(100),
});
export const TwitchStreamOnlineWireSchema = Schema.Struct({
  ...broadcaster,
  id: text(512),
  type: Schema.Literals([
    "live",
    "playlist",
    "watch_party",
    "premiere",
    "rerun",
  ]),
  started_at: text(100),
});
export const TwitchStreamOfflineWireSchema = Schema.Struct({
  ...broadcaster,
  id: text(512),
});
export const TwitchChannelUpdateWireSchema = Schema.Struct({
  ...broadcaster,
  title: Schema.String.check(Schema.isMaxLength(2000)),
  language: text(100),
  category_id: Schema.String.check(Schema.isMaxLength(512)),
  category_name: Schema.String.check(Schema.isMaxLength(200)),
  content_classification_labels: Schema.Array(text(100)).check(
    Schema.isMaxLength(100),
  ),
});
export const TwitchShoutoutReceiveWireSchema = Schema.Struct({
  ...broadcaster,
  from_broadcaster_user_id: text(512),
  from_broadcaster_user_login: text(100),
  from_broadcaster_user_name: text(120),
  viewer_count: count,
  started_at: text(100),
});
export const twitchChannelLifecycleTypes = [
  "channel.follow",
  "stream.online",
  "stream.offline",
  "channel.update",
  "channel.shoutout.receive",
] as const;
export type TwitchChannelLifecycleType =
  (typeof twitchChannelLifecycleTypes)[number];
export const twitchViewerCountEvent = "stream3.twitch.viewer_count.updated";
export const twitchViewerCountFilterSchema = (draft: boolean) =>
  Schema.Struct({
    min: Schema.optional(
      draft
        ? Schema.Union([count, Schema.String.check(Schema.isMaxLength(100))])
        : count,
    ),
    max: Schema.optional(
      draft
        ? Schema.Union([count, Schema.String.check(Schema.isMaxLength(100))])
        : count,
    ),
  }).check(
    Schema.makeFilter(
      (v) =>
        draft ||
        v.min === undefined ||
        v.max === undefined ||
        Number(v.min) <= Number(v.max) ||
        "Minimum viewers must not exceed maximum viewers.",
    ),
  );
export const TwitchViewerCountTriggerFilterSchema =
  twitchViewerCountFilterSchema(false);
export type TwitchViewerCountTriggerFilter =
  typeof TwitchViewerCountTriggerFilterSchema.Type;
export const twitchStreamUpdateFilterSchema = (draft: boolean) =>
  Schema.Struct({
    gameOnly: Schema.Boolean,
    gameId: Schema.optional(
      draft ? Schema.String.check(Schema.isMaxLength(512)) : text(512),
    ),
  });
export const TwitchStreamUpdateTriggerFilterSchema =
  twitchStreamUpdateFilterSchema(false);
export type TwitchStreamUpdateTriggerFilter =
  typeof TwitchStreamUpdateTriggerFilterSchema.Type;
export function matchesTwitchViewerCount(
  filter: TwitchViewerCountTriggerFilter,
  value: unknown,
) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    return false;
  if (typeof filter.min === "string" || typeof filter.max === "string")
    return false;
  if (filter.min === undefined)
    return filter.max === undefined || value === filter.max;
  return (
    value >= filter.min && (filter.max === undefined || value <= filter.max)
  );
}
export function matchesTwitchStreamUpdate(
  filter: TwitchStreamUpdateTriggerFilter,
  fields: AutomationRuntimeFields,
) {
  return (
    fields.streamUpdateObserved === true &&
    (fields.statusUpdate === true || fields.gameUpdate === true) &&
    (!filter.gameOnly || fields.gameUpdate === true) &&
    (filter.gameId === undefined ||
      (filter.gameId !== "" && fields.gameId === filter.gameId))
  );
}
export const twitchViewerCountEventExample = {
  account_id: "123",
  broadcaster_user_id: "123",
  viewerCount: 42,
  viewer_count: 42,
  previous_viewer_count: 40,
  observed_at: "2026-10-23T12:00:00Z",
  observation_kind: "poll",
};
export function twitchChannelLifecycleExample(
  event: string,
): AutomationRuntimeFields {
  const common = {
    providerType:
      event === "follow"
        ? "channel.follow"
        : event === "shoutout"
          ? "channel.shoutout.receive"
          : event === "channel_update"
            ? "channel.update"
            : event.replace("_", "."),
    channel_id: "123",
    name: "Channel",
  };
  switch (event) {
    case "follow":
      return {
        ...common,
        user_id: "456",
        user_login: "viewer",
        name: "Viewer",
        quantity: 1,
        unit: "followers",
        followed_at: "2026-10-23T12:00:00Z",
      };
    case "shoutout":
      return {
        ...common,
        user_id: "456",
        name: "Viewer",
        quantity: 42,
        unit: "viewers",
        from_broadcaster_user_login: "viewer",
        viewerCount: 42,
        started_at: "2026-10-23T12:00:00Z",
      };
    case "stream_online":
      return {
        ...common,
        stream_id: "stream-1",
        resource_id: "stream-1",
        stream_type: "live",
        started_at: "2026-10-23T12:00:00Z",
        startedAt: "2026-10-23T12:00:00Z",
        game: "Just Chatting",
        gameId: "509658",
        tag0: "English",
        tag1: "Cozy",
        tagCount: 2,
        tags: ["English", "Cozy"],
        tagsDelimited: "English,Cozy",
      };
    case "stream_offline":
      return {
        ...common,
        stream_id: "stream-1",
        resource_id: "stream-1",
        endedAt: "2026-10-23T13:00:00Z",
      };
    default:
      return {
        ...common,
        title: "New stream title",
        category: "Just Chatting",
        language: "en",
        content_classification_labels: [],
        streamUpdateObserved: true,
        status: "New stream title",
        oldStatus: "Previous stream title",
        statusUpdate: true,
        gameId: "509658",
        gameName: "Just Chatting",
        gameBoxArt: "https://example.com/game-285x380.jpg",
        oldGameId: "42",
        oldGameName: "Previous game",
        oldGameBoxArt: "https://example.com/old-game-285x380.jpg",
        gameUpdate: true,
      };
  }
}
export const twitchChannelLifecycleFieldLabels: Record<string, string> = {
  viewerCount: "Viewer count",
  viewer_count: "Observed viewers",
  previous_viewer_count: "Previous viewers",
  observed_at: "Observed at",
  observation_kind: "Observation kind",
  status: "Stream title",
  oldStatus: "Previous title",
  statusUpdate: "Title changed",
  gameId: "Game ID",
  gameName: "Game",
  gameBoxArt: "Game box art",
  oldGameId: "Previous game ID",
  oldGameName: "Previous game",
  oldGameBoxArt: "Previous box art",
  gameUpdate: "Game changed",
  streamUpdateObserved: "Previous snapshot known",
  startedAt: "Started at",
  endedAt: "Offline observed at",
  tagsDelimited: "Tags (comma separated)",
  tagCount: "Tag count",
  content_classification_labels: "Content labels",
};
