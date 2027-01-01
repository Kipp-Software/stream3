import * as Schema from "effect/Schema";
import {
  YoutubeModerationIdentitySchema,
  YoutubeBroadcastMetadataSchema,
  YoutubeBroadcastStatisticsSchema,
  YoutubeBroadcastBaseFieldsSchema,
  YoutubeBroadcastDescriptionSchema,
  YoutubeBroadcastTitleSchema,
  YoutubeBroadcastPrivacySchema,
  YoutubeBroadcastLifecycleSchema,
  YoutubeBroadcastCountTextSchema,
  YoutubeBroadcastTimeSchema,
  youtubeBroadcastStatisticNames,
  type YoutubeBroadcastProjection,
} from "@stream3/contracts";
import { providerInstantNanoseconds } from "./provider-time";
const text = (maximum: number) =>
  Schema.String.check(Schema.isMaxLength(maximum));
const time = YoutubeBroadcastTimeSchema;
const id = YoutubeModerationIdentitySchema;
const sharedSnippet = {
  channelId: id,
  title: Schema.optional(YoutubeBroadcastTitleSchema),
  description: Schema.optional(YoutubeBroadcastDescriptionSchema),
  publishedAt: Schema.optional(time),
  defaultLanguage: Schema.optional(text(100)),
  defaultAudioLanguage: Schema.optional(text(100)),
  tags: Schema.optional(
    Schema.Array(text(500)).check(
      Schema.isMaxLength(500),
      Schema.makeFilter((values) => values.join(",").length <= 2000),
    ),
  ),
};
const liveTimes = {
  scheduledStartTime: Schema.optional(time),
  scheduledEndTime: Schema.optional(time),
  actualStartTime: Schema.optional(time),
  actualEndTime: Schema.optional(time),
};
const resourceSchema = Schema.Struct({
  id,
  snippet: Schema.Struct({
    ...sharedSnippet,
    publishedAt: time,
    liveChatId: Schema.optional(id),
    ...liveTimes,
  }),
  status: Schema.Struct({
    lifeCycleStatus: YoutubeBroadcastLifecycleSchema,
    privacyStatus: Schema.optional(YoutubeBroadcastPrivacySchema),
  }),
});
export type YoutubeBroadcastResource = typeof resourceSchema.Type;
const decimal = YoutubeBroadcastCountTextSchema;
const wireStats = Schema.Struct({
  likeCount: Schema.optional(decimal),
  dislikeCount: Schema.optional(decimal),
  viewCount: Schema.optional(decimal),
  favoriteCount: Schema.optional(decimal),
  commentCount: Schema.optional(decimal),
});
const videoSchema = Schema.Struct({
  id,
  snippet: Schema.Struct(sharedSnippet),
  status: Schema.optional(
    Schema.Struct({
      privacyStatus: Schema.optional(YoutubeBroadcastPrivacySchema),
    }),
  ),
  statistics: Schema.optional(wireStats),
  liveStreamingDetails: Schema.optional(
    Schema.Struct({
      ...liveTimes,
      concurrentViewers: Schema.optional(decimal),
      activeLiveChatId: Schema.optional(id),
    }),
  ),
});
export type YoutubeBroadcastVideo = typeof videoSchema.Type;
const page = <S extends Schema.Top>(item: S) =>
  Schema.Struct({
    items: Schema.Array(item).check(Schema.isMaxLength(50)),
    nextPageToken: Schema.optional(text(2048).check(Schema.isMinLength(1))),
  });
export class YoutubeBroadcastPayloadError extends Error {
  constructor() {
    super(
      "YouTube broadcast data is incomplete, inconsistent, or exceeds supported public identity, metadata, timestamp or exact numeric bounds.",
    );
  }
}
function owned<
  T extends {
    readonly id: string;
    readonly snippet: { readonly channelId: string };
  },
>(items: readonly T[], accountId: string): void {
  Schema.decodeUnknownSync(id)(accountId);
  if (
    new Set(items.map((item) => item.id)).size !== items.length ||
    items.some((item) => item.snippet.channelId !== accountId)
  )
    throw Error();
}
export function projectYoutubeBroadcastPage(
  value: unknown,
  context: { readonly accountId: string },
) {
  try {
    const result = Schema.decodeUnknownSync(page(resourceSchema))(value);
    owned(result.items, context.accountId);
    return result;
  } catch {
    throw new YoutubeBroadcastPayloadError();
  }
}
export function projectYoutubeBroadcastVideoPage(
  value: unknown,
  context: { readonly accountId: string },
) {
  try {
    const result = Schema.decodeUnknownSync(page(videoSchema))(value);
    owned(result.items, context.accountId);
    if (result.nextPageToken !== undefined) throw Error();
    for (const video of result.items) exactStatistics(video);
    return result.items;
  } catch {
    throw new YoutubeBroadcastPayloadError();
  }
}
function exactStatistics(video?: YoutubeBroadcastVideo) {
  const exact = {
    ...video?.statistics,
    ...(video?.liveStreamingDetails?.concurrentViewers === undefined
      ? {}
      : { concurrentViewers: video.liveStreamingDetails.concurrentViewers }),
  };
  const numbers: Record<string, number> = {};
  for (const key of youtubeBroadcastStatisticNames) {
    const value = exact[key];
    if (value !== undefined) {
      const parsed = Number(value);
      if (!Number.isSafeInteger(parsed) || String(parsed) !== value)
        throw new YoutubeBroadcastPayloadError();
      numbers[key] = parsed;
    }
  }
  return { ...numbers, statistics_exact: exact };
}
/** Both arguments have passed the owning page boundary; no second provider decode. */
export function projectYoutubeBroadcast(
  resource: YoutubeBroadcastResource,
  video?: YoutubeBroadcastVideo,
): YoutubeBroadcastProjection {
  if (
    video &&
    (video.id !== resource.id ||
      video.snippet.channelId !== resource.snippet.channelId)
  )
    throw new YoutubeBroadcastPayloadError();
  const snippet = { ...resource.snippet, ...video?.snippet };
  const details = { ...resource.snippet, ...video?.liveStreamingDetails };
  const metadata = Schema.decodeUnknownSync(YoutubeBroadcastMetadataSchema)({
    ...(snippet.title !== undefined ? { title: snippet.title } : {}),
    ...(snippet.description !== undefined
      ? { description: snippet.description }
      : {}),
    ...((video?.status?.privacyStatus ?? resource.status.privacyStatus)
      ? {
          privacy:
            video?.status?.privacyStatus ?? resource.status.privacyStatus,
        }
      : {}),
    publishedAt: resource.snippet.publishedAt,
    ...(snippet.defaultLanguage !== undefined
      ? { defaultLanguage: snippet.defaultLanguage }
      : {}),
    ...(snippet.defaultAudioLanguage !== undefined
      ? { defaultAudioLanguage: snippet.defaultAudioLanguage }
      : {}),
    ...(snippet.tags !== undefined ? { tags: snippet.tags.join(",") } : {}),
    ...(resource.snippet.liveChatId !== undefined
      ? { liveChatId: resource.snippet.liveChatId }
      : video?.liveStreamingDetails?.activeLiveChatId !== undefined
        ? { liveChatId: video.liveStreamingDetails.activeLiveChatId }
        : {}),
    ...(details.scheduledStartTime !== undefined
      ? { scheduledStartTime: details.scheduledStartTime }
      : {}),
    ...(details.scheduledEndTime !== undefined
      ? { scheduledEndTime: details.scheduledEndTime }
      : {}),
    ...(details.actualStartTime !== undefined
      ? { actualStartTime: details.actualStartTime }
      : {}),
    ...(details.actualEndTime !== undefined
      ? { actualEndTime: details.actualEndTime }
      : {}),
  });
  const fields = Schema.decodeUnknownSync(YoutubeBroadcastBaseFieldsSchema)({
    account_id: resource.snippet.channelId,
    broadcastUserId: resource.snippet.channelId,
    broadcastId: resource.id,
    "broadcast.id": resource.id,
    "broadcast.status": resource.status.lifeCycleStatus,
    ...(metadata.title !== undefined
      ? { "broadcast.title": metadata.title }
      : {}),
    ...(metadata.description !== undefined
      ? { "broadcast.description": metadata.description }
      : {}),
    ...(metadata.privacy !== undefined
      ? { "broadcast.privacy": metadata.privacy }
      : {}),
    ...(metadata.publishedAt !== undefined
      ? { "broadcast.publishedAt": metadata.publishedAt }
      : {}),
    ...(metadata.defaultLanguage !== undefined
      ? { "broadcast.defaultLanguage": metadata.defaultLanguage }
      : {}),
    ...(metadata.defaultAudioLanguage !== undefined
      ? { "broadcast.defaultAudioLanguage": metadata.defaultAudioLanguage }
      : {}),
    ...(metadata.tags !== undefined ? { "broadcast.tags": metadata.tags } : {}),
    ...(metadata.liveChatId !== undefined
      ? { live_chat_id: metadata.liveChatId }
      : {}),
    ...(metadata.scheduledStartTime !== undefined
      ? { scheduled_start_time: metadata.scheduledStartTime }
      : {}),
    ...(metadata.scheduledEndTime !== undefined
      ? { scheduled_end_time: metadata.scheduledEndTime }
      : {}),
    ...(metadata.actualStartTime !== undefined
      ? { actual_start_time: metadata.actualStartTime }
      : {}),
    ...(metadata.actualEndTime !== undefined
      ? { actual_end_time: metadata.actualEndTime }
      : {}),
  });
  return {
    id: resource.id,
    accountId: resource.snippet.channelId,
    status: resource.status.lifeCycleStatus,
    metadata,
    statistics: Schema.decodeUnknownSync(YoutubeBroadcastStatisticsSchema)(
      exactStatistics(video),
    ),
    fields,
  };
}
/** Only call after a complete owned collection; API list order is not a contract. */
export function selectYoutubeBroadcastInventory(
  resources: readonly YoutubeBroadcastResource[],
): readonly YoutubeBroadcastResource[] {
  if (new Set(resources.map((item) => item.id)).size !== resources.length)
    throw new YoutubeBroadcastPayloadError();
  return [...resources]
    .sort((a, b) => {
      // An old, still-live broadcast must remain selectable ahead of future schedules.
      const live = (item: YoutubeBroadcastResource) =>
        ["live", "liveStarting", "testing", "testStarting"].includes(
          item.status.lifeCycleStatus,
        );
      if (live(a) !== live(b)) return live(a) ? -1 : 1;
      const left = providerInstantNanoseconds(a.snippet.publishedAt),
        right = providerInstantNanoseconds(b.snippet.publishedAt);
      return left === right
        ? a.id < b.id
          ? -1
          : a.id > b.id
            ? 1
            : 0
        : left > right
          ? -1
          : 1;
    })
    .slice(0, 20);
}
