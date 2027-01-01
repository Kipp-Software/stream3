import * as Schema from "effect/Schema";
import { YoutubeModerationIdentitySchema } from "./youtube-moderation";
import { YoutubeProfileImageSchema } from "./youtube-user-info";
import { isProviderTimestamp } from "../integrations/provider-time";

export const youtubeBroadcastEvents = {
  added: "stream3.youtube.broadcast_added",
  removed: "stream3.youtube.broadcast_removed",
  started: "stream3.youtube.broadcast_started",
  ended: "stream3.youtube.broadcast_ended",
  monitoring_started: "stream3.youtube.broadcast_monitoring_started",
  monitoring_ended: "stream3.youtube.broadcast_monitoring_ended",
  statistics_updated: "stream3.youtube.broadcast_statistics_updated",
  updated: "stream3.youtube.broadcast_updated",
} as const;
export type YoutubeBroadcastEvent =
  (typeof youtubeBroadcastEvents)[keyof typeof youtubeBroadcastEvents];
export function isYoutubeBroadcastEvent(
  value: string,
): value is YoutubeBroadcastEvent {
  return Object.values(youtubeBroadcastEvents).some((event) => event === value);
}
const text = (maximum: number) =>
  Schema.String.check(Schema.isMaxLength(maximum));
export const YoutubeBroadcastDescriptionSchema = text(5000).check(
  Schema.makeFilter(
    (value) =>
      !/[\uD800-\uDFFF]/u.test(value) &&
      new TextEncoder().encode(value).byteLength <= 5000,
  ),
);
export const YoutubeBroadcastTitleSchema = text(200).check(
  Schema.makeFilter(
    (value) =>
      !/[\uD800-\uDFFF]/u.test(value) && Array.from(value).length <= 100,
  ),
);
export const YoutubeBroadcastTimeSchema = text(100).check(
  Schema.makeFilter(isProviderTimestamp),
);
export const YoutubeBroadcastLifecycleSchema = text(100).check(
  Schema.isMinLength(1),
);
export const YoutubeBroadcastPrivacySchema = Schema.Literals([
  "public",
  "private",
  "unlisted",
]);
export const YoutubeBroadcastMetadataSchema = Schema.Struct({
  title: Schema.optional(YoutubeBroadcastTitleSchema),
  description: Schema.optional(YoutubeBroadcastDescriptionSchema),
  privacy: Schema.optional(YoutubeBroadcastPrivacySchema),
  publishedAt: Schema.optional(YoutubeBroadcastTimeSchema),
  defaultLanguage: Schema.optional(text(100)),
  defaultAudioLanguage: Schema.optional(text(100)),
  tags: Schema.optional(text(2000)),
  liveChatId: Schema.optional(YoutubeModerationIdentitySchema),
  scheduledStartTime: Schema.optional(YoutubeBroadcastTimeSchema),
  scheduledEndTime: Schema.optional(YoutubeBroadcastTimeSchema),
  actualStartTime: Schema.optional(YoutubeBroadcastTimeSchema),
  actualEndTime: Schema.optional(YoutubeBroadcastTimeSchema),
});
export type YoutubeBroadcastMetadata =
  typeof YoutubeBroadcastMetadataSchema.Type;
export const youtubeBroadcastStatisticNames = [
  "likeCount",
  "dislikeCount",
  "viewCount",
  "favoriteCount",
  "commentCount",
  "concurrentViewers",
] as const;
const decimal = Schema.String.check(
  Schema.isMaxLength(20),
  Schema.isPattern(/^(0|[1-9][0-9]*)$/),
  Schema.makeFilter(
    (value) =>
      value.length <= 20 &&
      /^(0|[1-9][0-9]*)$/.test(value) &&
      BigInt(value) <= 18446744073709551615n,
  ),
);
export { decimal as YoutubeBroadcastCountTextSchema };
const numeric = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
export const YoutubeBroadcastExactStatisticsSchema = Schema.Struct({
  likeCount: Schema.optional(decimal),
  dislikeCount: Schema.optional(decimal),
  viewCount: Schema.optional(decimal),
  favoriteCount: Schema.optional(decimal),
  commentCount: Schema.optional(decimal),
  concurrentViewers: Schema.optional(decimal),
});
export const YoutubeBroadcastStatisticsSchema = Schema.Struct({
  likeCount: Schema.optional(numeric),
  dislikeCount: Schema.optional(numeric),
  viewCount: Schema.optional(numeric),
  favoriteCount: Schema.optional(numeric),
  commentCount: Schema.optional(numeric),
  concurrentViewers: Schema.optional(numeric),
  statistics_exact: YoutubeBroadcastExactStatisticsSchema,
}).check(
  Schema.makeFilter((value) =>
    youtubeBroadcastStatisticNames.every((key) =>
      value.statistics_exact[key] === undefined
        ? value[key] === undefined
        : value[key] !== undefined &&
          String(value[key]) === value.statistics_exact[key],
    ),
  ),
);
export type YoutubeBroadcastStatistics =
  typeof YoutubeBroadcastStatisticsSchema.Type;
export const YoutubeBroadcastBaseFieldsSchema = Schema.Struct({
  account_id: YoutubeModerationIdentitySchema,
  broadcastUserId: YoutubeModerationIdentitySchema,
  broadcastId: YoutubeModerationIdentitySchema,
  "broadcast.id": YoutubeModerationIdentitySchema,
  broadcastUserProfileImage: Schema.optional(YoutubeProfileImageSchema),
  "broadcast.title": Schema.optional(YoutubeBroadcastTitleSchema),
  "broadcast.description": Schema.optional(YoutubeBroadcastDescriptionSchema),
  "broadcast.privacy": Schema.optional(YoutubeBroadcastPrivacySchema),
  "broadcast.status": YoutubeBroadcastLifecycleSchema,
  "broadcast.publishedAt": Schema.optional(YoutubeBroadcastTimeSchema),
  "broadcast.defaultLanguage": Schema.optional(text(100)),
  "broadcast.defaultAudioLanguage": Schema.optional(text(100)),
  "broadcast.tags": Schema.optional(text(2000)),
  live_chat_id: Schema.optional(YoutubeModerationIdentitySchema),
  scheduled_start_time: Schema.optional(YoutubeBroadcastTimeSchema),
  scheduled_end_time: Schema.optional(YoutubeBroadcastTimeSchema),
  actual_start_time: Schema.optional(YoutubeBroadcastTimeSchema),
  actual_end_time: Schema.optional(YoutubeBroadcastTimeSchema),
});
export type YoutubeBroadcastBaseFields =
  typeof YoutubeBroadcastBaseFieldsSchema.Type;
export type YoutubeBroadcastProjection = {
  readonly id: string;
  readonly accountId: string;
  readonly status: string;
  readonly metadata: YoutubeBroadcastMetadata;
  readonly statistics: YoutubeBroadcastStatistics;
  readonly fields: YoutubeBroadcastBaseFields;
};
export const YoutubeBroadcastReasonSchema = Schema.Literals([
  "inventory-added",
  "observed-created",
  "inventory-removed",
  "observed-removed",
  "manual",
  "auto-live",
  "non-live-timeout",
  "completed",
  "account-disconnected",
  "account-changed",
  "grant-changed",
  "shutdown",
  "process-restarted",
  "resource-unavailable",
  "observed-live",
  "observed-complete",
  "metadata-changed",
  "statistics-changed",
]);
export type YoutubeBroadcastReason = typeof YoutubeBroadcastReasonSchema.Type;
const observation = {
  observed_at: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
  ),
  continuity: Schema.Literals(["continuous", "partial"]),
  reason: YoutubeBroadcastReasonSchema,
};
export const YoutubeBroadcastFieldsSchema = Schema.Struct({
  ...YoutubeBroadcastBaseFieldsSchema.fields,
  ...observation,
  likeCount: Schema.optional(numeric),
  dislikeCount: Schema.optional(numeric),
  viewCount: Schema.optional(numeric),
  favoriteCount: Schema.optional(numeric),
  commentCount: Schema.optional(numeric),
  concurrentViewers: Schema.optional(numeric),
  statistics_exact: Schema.optional(YoutubeBroadcastExactStatisticsSchema),
}).check(
  Schema.makeFilter(
    (value) =>
      value.account_id === value.broadcastUserId &&
      value.broadcastId === value["broadcast.id"] &&
      youtubeBroadcastStatisticNames.every((key) =>
        value.statistics_exact?.[key] === undefined
          ? value[key] === undefined
          : value[key] !== undefined &&
            String(value[key]) === value.statistics_exact[key],
      ),
  ),
);
export const YoutubeBroadcastMetadataFieldsSchema = Schema.Struct({
  ...YoutubeBroadcastBaseFieldsSchema.fields,
  ...observation,
}).check(
  Schema.makeFilter(
    (value) =>
      value.account_id === value.broadcastUserId &&
      value.broadcastId === value["broadcast.id"],
  ),
);
/** Statistics aliases belong only to the statistics trigger's discovery schema. */
export function youtubeBroadcastFieldsSchema(event: YoutubeBroadcastEvent) {
  return event === youtubeBroadcastEvents.statistics_updated
    ? YoutubeBroadcastFieldsSchema
    : YoutubeBroadcastMetadataFieldsSchema;
}
export type YoutubeBroadcastFields = typeof YoutubeBroadcastFieldsSchema.Type;
export function youtubeBroadcastFields(
  projection: YoutubeBroadcastProjection,
  event: YoutubeBroadcastEvent,
  observation: {
    readonly observedAt: number;
    readonly continuity: "continuous" | "partial";
    readonly reason: YoutubeBroadcastReason;
  },
): YoutubeBroadcastFields {
  return Schema.decodeUnknownSync(YoutubeBroadcastFieldsSchema)({
    ...projection.fields,
    ...(event === youtubeBroadcastEvents.statistics_updated
      ? projection.statistics
      : {}),
    observed_at: observation.observedAt,
    continuity: observation.continuity,
    reason: observation.reason,
  });
}
const exampleReasons: Record<YoutubeBroadcastEvent, YoutubeBroadcastReason> = {
  [youtubeBroadcastEvents.added]: "observed-created",
  [youtubeBroadcastEvents.removed]: "inventory-removed",
  [youtubeBroadcastEvents.started]: "observed-live",
  [youtubeBroadcastEvents.ended]: "observed-complete",
  [youtubeBroadcastEvents.monitoring_started]: "manual",
  [youtubeBroadcastEvents.monitoring_ended]: "manual",
  [youtubeBroadcastEvents.updated]: "metadata-changed",
  [youtubeBroadcastEvents.statistics_updated]: "statistics-changed",
};
export function youtubeBroadcastMinimalExample(
  event: YoutubeBroadcastEvent,
): YoutubeBroadcastFields {
  return {
    account_id: "UC-example",
    broadcastUserId: "UC-example",
    broadcastId: "broadcast-example",
    "broadcast.id": "broadcast-example",
    "broadcast.status": "live",
    observed_at: 1792929600000,
    continuity: "partial",
    reason: exampleReasons[event],
    ...(event === youtubeBroadcastEvents.statistics_updated
      ? { statistics_exact: {} }
      : {}),
  };
}
export function youtubeBroadcastExample(
  event: YoutubeBroadcastEvent,
): YoutubeBroadcastFields {
  return {
    ...youtubeBroadcastMinimalExample(event),
    "broadcast.title": "Example broadcast",
    "broadcast.description": "A public broadcast description.",
    "broadcast.privacy": "public",
    "broadcast.publishedAt": "2026-10-25T12:00:00Z",
    "broadcast.tags": "Gaming,Horizontal",
    ...(event === youtubeBroadcastEvents.statistics_updated
      ? {
          likeCount: 0,
          viewCount: 42,
          concurrentViewers: 3,
          statistics_exact: {
            likeCount: "0",
            viewCount: "42",
            concurrentViewers: "3",
          },
        }
      : {}),
  };
}
