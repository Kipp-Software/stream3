import * as Schema from "effect/Schema";
import {
  projectYoutubeBroadcast,
  projectYoutubeBroadcastPage,
  projectYoutubeBroadcastVideoPage,
  selectYoutubeBroadcastInventory,
  type YoutubeBroadcastResource,
} from "@stream3/providers/youtube-broadcast-events";
import {
  YoutubeModerationIdentitySchema,
  YoutubeBroadcastCountTextSchema,
  type YoutubeBroadcastProjection,
  type YoutubeBroadcastMonitoringStatus,
} from "@stream3/contracts";
import type { MetricBatch } from "../metrics/repository.ts";
import type * as Owner from "../metrics/youtube-broadcasts.ts";
import type { Success } from "effect/Effect";
import { RequestError } from "@stream3/workflows/errors";
import { ProviderError } from "@stream3/providers/accounts";

const base = "https://www.googleapis.com/youtube/v3";
const parts = "id,snippet,status";
const exactCount = YoutubeBroadcastCountTextSchema.check(
  Schema.makeFilter((value) => Number.isSafeInteger(Number(value))),
);
const channelPage = Schema.Struct({
  items: Schema.Array(
    Schema.Struct({
      id: YoutubeModerationIdentitySchema,
      statistics: Schema.Struct({
        hiddenSubscriberCount: Schema.optional(Schema.Boolean),
        subscriberCount: Schema.optional(exactCount),
        viewCount: Schema.optional(exactCount),
        videoCount: Schema.optional(exactCount),
      }),
    }),
  ).check(Schema.isMaxLength(1)),
  nextPageToken: Schema.optional(Schema.String),
});
type Request = (url: string) => Promise<unknown>;
export type YoutubeBroadcastHooks = {
  status: (accountId: string) => Promise<YoutubeBroadcastMonitoringStatus>;
  plan: (
    accountId: string,
  ) => Promise<Success<ReturnType<typeof Owner.readPlan>>>;
  change: (
    change: Owner.YoutubeBroadcastConfigurationChange,
    authority: Owner.YoutubeBroadcastAuthority,
  ) => Promise<YoutubeBroadcastMonitoringStatus>;
  observe: (
    frame: Owner.YoutubeBroadcastFrame,
    batch: MetricBatch,
    selectedId: string | undefined,
    isCurrent: () => boolean,
    metricError?: string,
    retrying?: (message: string) => void,
  ) => Promise<unknown>;
  gap: (
    accountId: string,
    authority: Owner.YoutubeBroadcastAuthority,
    error?: string,
  ) => Promise<void>;
  retire: (
    accountId: string,
    reason: Parameters<typeof Owner.retire>[2],
    authority: Owner.YoutubeBroadcastAuthority,
  ) => Promise<void>;
};

export const youtubeBroadcastCollectionLimits = {
  discoveryPages: 16,
  discoveryRows: 800,
  bytes: 8 * 1024 * 1024,
  nativeIds: 40,
  selectedIds: 41,
} as const;
const compareIds = (left: string, right: string) =>
  left < right ? -1 : left > right ? 1 : 0;
const discoveryFailure =
  "YouTube inventory could not be refreshed completely. Previous inventory is retained and known broadcasts remain monitored. Refresh again after checking the connection and permissions.";
const discoveryCapacity =
  "YouTube inventory exceeds the complete scan limit (800 broadcasts / 16 pages / 8 MiB). Previous inventory is retained and known broadcasts remain monitored. A smaller owned inventory or a higher supported scan limit is required before discovery can resume.";
const retainedCapacity =
  "The new YouTube inventory and retained monitoring targets exceed 40 resources. Previous inventory is retained. Unmonitor a retained target, or refresh after an unmonitored live target leaves the live state, to release its retained suppression.";
const collectionError = () =>
  new RequestError(
    "YouTube returned an incomplete, unexpected or oversized owned broadcast collection.",
  );
const isThrottled = (error: unknown): error is ProviderError =>
  error instanceof ProviderError &&
  (error.status === 429 ||
    ["quotaExceeded", "dailyLimitExceeded", "dailyLimitExceededUnreg"].includes(
      error.reason,
    ) ||
    error.retryAfterMs > 0);

/** One cancellation-bound account collection. Discovery failure never replaces the prior inventory. */
export async function collectYoutubeBroadcasts(
  options: {
    accountId: string;
    ids: readonly string[];
    /** Monitoring and suppression targets that must survive an inventory window replacement. */
    retainedIds?: readonly string[];
    discover: boolean;
    selectedId?: string;
    observedAt: number;
    frameId: string;
  },
  request: Request,
  check: () => void,
) {
  check();
  const context = { accountId: options.accountId };
  const validateId = Schema.decodeUnknownSync(YoutubeModerationIdentitySchema);
  try {
    validateId(options.accountId);
    for (const value of [
      ...options.ids,
      ...(options.retainedIds ?? []),
      ...(options.selectedId === undefined ? [] : [options.selectedId]),
    ])
      validateId(value);
    if (
      new Set(options.ids).size > youtubeBroadcastCollectionLimits.nativeIds ||
      new Set(options.retainedIds).size >
        youtubeBroadcastCollectionLimits.nativeIds ||
      !Number.isSafeInteger(options.observedAt) ||
      options.observedAt < 0 ||
      !options.frameId ||
      options.frameId.length > 200
    )
      throw Error();
  } catch {
    throw collectionError();
  }
  const fetch = async (url: string) => {
    check();
    const value = await request(url);
    check();
    return value;
  };
  const bytes = (value: unknown) => {
    try {
      const json = JSON.stringify(value);
      if (json === undefined) throw Error();
      return new TextEncoder().encode(json).byteLength;
    } catch {
      throw collectionError();
    }
  };
  let inventoryResources: readonly YoutubeBroadcastResource[] | undefined;
  let discoveryError: string | undefined;
  const byId = new Map<string, YoutubeBroadcastResource>();
  if (options.discover) {
    try {
      const all: YoutubeBroadcastResource[] = [];
      const cursors = new Set<string>();
      const found = new Set<string>();
      let token: string | undefined;
      let totalBytes = 0;
      for (
        let page = 0;
        page < youtubeBroadcastCollectionLimits.discoveryPages;
        page++
      ) {
        const value = await fetch(
          `${base}/liveBroadcasts?mine=true&broadcastType=all&maxResults=50&part=${parts}${token ? `&pageToken=${encodeURIComponent(token)}` : ""}`,
        );
        totalBytes += bytes(value);
        if (totalBytes > youtubeBroadcastCollectionLimits.bytes)
          throw new RequestError(discoveryCapacity);
        const result = projectYoutubeBroadcastPage(value, context);
        for (const resource of result.items) {
          if (found.has(resource.id)) throw collectionError();
          found.add(resource.id);
          all.push(resource);
        }
        if (all.length > youtubeBroadcastCollectionLimits.discoveryRows)
          throw new RequestError(discoveryCapacity);
        token = result.nextPageToken;
        if (!token) break;
        if (cursors.has(token)) throw collectionError();
        cursors.add(token);
      }
      if (token) throw new RequestError(discoveryCapacity);
      const selected = selectYoutubeBroadcastInventory(all);
      if (
        new Set([
          ...selected.map((item) => item.id),
          ...(options.retainedIds ?? []),
        ]).size > youtubeBroadcastCollectionLimits.nativeIds
      )
        throw new RequestError(retainedCapacity);
      inventoryResources = selected;
      // Reuse exact known resources from the complete scan; never leak a partial scan into monitoring.
      for (const resource of all) byId.set(resource.id, resource);
    } catch (error) {
      check();
      if (isThrottled(error)) throw error;
      discoveryError =
        error instanceof RequestError &&
        [discoveryCapacity, retainedCapacity].includes(error.message)
          ? error.message
          : error instanceof ProviderError
            ? `${error.message} Previous inventory is retained and known broadcasts remain monitored.`
            : discoveryFailure;
    }
  }
  const nativeIds =
    inventoryResources === undefined
      ? options.ids
      : [
          ...inventoryResources.map((item) => item.id),
          ...(options.retainedIds ?? []),
        ];
  const requested = [
    ...new Set([
      ...nativeIds,
      ...(options.selectedId === undefined ? [] : [options.selectedId]),
    ]),
  ].sort(compareIds);
  if (requested.length > youtubeBroadcastCollectionLimits.selectedIds)
    throw collectionError();
  let routineBytes = 0;
  const routineFetch = async (url: string) => {
    const value = await fetch(url);
    routineBytes += bytes(value);
    if (routineBytes > youtubeBroadcastCollectionLimits.bytes)
      throw collectionError();
    return value;
  };
  // A complete owned scan can exclude a previously known ID without that
  // resource having disappeared. Confirm absences with the same exact lookup
  // used for retained broadcasts. The latest-20 window alone proves nothing.
  const candidates = inventoryResources
    ? [...new Set(options.ids)].filter((id) => !byId.has(id))
    : [];
  const missingResources = [
    ...new Set([
      ...requested.filter((value) => !byId.has(value)),
      ...candidates,
    ]),
  ].sort(compareIds);
  if (missingResources.length > youtubeBroadcastCollectionLimits.selectedIds)
    throw collectionError();
  if (missingResources.length) {
    const result = projectYoutubeBroadcastPage(
      await routineFetch(
        `${base}/liveBroadcasts?part=${parts}&broadcastType=all&maxResults=50&id=${encodeURIComponent(missingResources.join(","))}`,
      ),
      context,
    );
    if (
      result.nextPageToken !== undefined ||
      result.items.some((item) => !missingResources.includes(item.id))
    )
      throw collectionError();
    for (const item of result.items) byId.set(item.id, item);
  }
  const videos = new Map<
    string,
    ReturnType<typeof projectYoutubeBroadcastVideoPage>[number]
  >();
  if (requested.length) {
    const items = projectYoutubeBroadcastVideoPage(
      await routineFetch(
        `${base}/videos?part=id,snippet,status,statistics,liveStreamingDetails&id=${encodeURIComponent(requested.join(","))}`,
      ),
      context,
    );
    if (items.some((item) => !requested.includes(item.id)))
      throw collectionError();
    for (const item of items) videos.set(item.id, item);
  }
  const observations: YoutubeBroadcastProjection[] = [];
  const missingIds: string[] = [];
  for (const value of requested) {
    const resource = byId.get(value),
      video = videos.get(value);
    if (resource && video)
      observations.push(projectYoutubeBroadcast(resource, video));
    else missingIds.push(value);
  }
  const inventory = inventoryResources?.map((item) =>
    projectYoutubeBroadcast(item, videos.get(item.id)),
  );
  const updates: MetricBatch["updates"][number][] = [];
  let metricError: string | undefined;
  try {
    const result = Schema.decodeUnknownSync(channelPage)(
      await routineFetch(
        `${base}/channels?part=statistics&id=${encodeURIComponent(options.accountId)}`,
      ),
    );
    const channel = result.items[0];
    if (
      result.nextPageToken !== undefined ||
      !channel ||
      channel.id !== options.accountId
    )
      throw Error();
    const stats = channel.statistics;
    updates.push(
      {
        key: "youtube.subscribers",
        value:
          stats.hiddenSubscriberCount === true
            ? null
            : stats.subscriberCount === undefined
              ? null
              : Number(stats.subscriberCount),
      },
      {
        key: "youtube.views",
        value: stats.viewCount === undefined ? null : Number(stats.viewCount),
      },
      {
        key: "youtube.videos",
        value: stats.videoCount === undefined ? null : Number(stats.videoCount),
      },
    );
  } catch (error) {
    check();
    if (isThrottled(error)) throw error;
    metricError =
      "YouTube channel metrics are unavailable; broadcast observations remain independent.";
  }
  const selected =
    options.selectedId === undefined
      ? undefined
      : videos.get(options.selectedId);
  // Preserve the existing selected-video gauge semantics. Typed source fields keep absence distinct from zero.
  if (selected && byId.has(selected.id)) {
    const details = selected.liveStreamingDetails,
      stats = selected.statistics;
    const count = (value: string | undefined) =>
      value === undefined ? null : Number(value);
    updates.push(
      {
        key: "youtube.viewers",
        value: details?.actualEndTime ? 0 : count(details?.concurrentViewers),
      },
      {
        key: "youtube.is_live",
        value: !!details?.actualStartTime && !details.actualEndTime,
      },
      { key: "youtube.video_views", value: count(stats?.viewCount) },
      { key: "youtube.likes", value: count(stats?.likeCount) },
      { key: "youtube.comments", value: count(stats?.commentCount) },
      ...(selected.snippet.title === undefined
        ? []
        : [{ key: "youtube.title", value: selected.snippet.title }]),
    );
  }
  check();
  return {
    observations,
    removedIds: candidates.filter((id) => !byId.has(id)),
    missingIds,
    inventory,
    metricError,
    discoveryError,
    batch: {
      id: options.frameId,
      sourceId: "youtube",
      observedAt: options.observedAt,
      origin: "api" as const,
      updates,
    },
  };
}
