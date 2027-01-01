import {
  KickCategoryThumbnailSchema,
  isProviderTimestamp,
  type MetricsSnapshot,
} from "@stream3/contracts";
import * as Schema from "effect/Schema";

/** Shared public presence context only uses fresh, matching, nonmanual metric facts. */
export function presenceContext(
  platform: "kick" | "twitch",
  accountId: string,
  observedAt: number,
  snapshot?: MetricsSnapshot,
) {
  const source = snapshot?.sources.find(
    (source) =>
      source.id === platform &&
      source.kind === platform &&
      source.accountId === accountId &&
      source.enabled &&
      source.status === "connected",
  );
  const reading = (key: string) => {
    const metric = source && snapshot?.metrics[`${platform}.${key}`];
    return metric &&
      metric.sourceId === platform &&
      metric.status === "fresh" &&
      metric.origin !== "manual" &&
      Number.isSafeInteger(metric.receivedAt) &&
      metric.receivedAt <= observedAt &&
      Number.isSafeInteger(metric.observedAt) &&
      metric.observedAt <= observedAt &&
      observedAt - metric.receivedAt <= metric.staleAfterMs
      ? metric
      : undefined;
  };
  const live = reading("is_live"),
    count = reading("viewers"),
    title = reading("title"),
    category = platform === "kick" ? reading("category") : undefined;
  const isLive = typeof live?.value === "boolean" ? live.value : undefined;
  const viewerCount =
    typeof count?.value === "number" &&
    Number.isSafeInteger(count.value) &&
    count.value >= 0
      ? count.value
      : undefined;
  const text =
    typeof title?.value === "string" && title.value.length <= 2000
      ? title.value
      : undefined;
  const categoryName =
    typeof category?.value === "string" && category.value.length <= 2000
      ? category.value
      : undefined;
  const kickText = (key: string, valid: (text: string) => boolean) => {
    const value = platform === "kick" ? reading(key) : undefined;
    return typeof value?.value === "string" && valid(value.value)
      ? { value: value.value, observedAt: value.observedAt }
      : undefined;
  };
  const categoryId = kickText(
    "category_id",
    (text) => /^[1-9]\d*$/.test(text) && Number.isSafeInteger(Number(text)),
  );
  const categoryThumbnail = kickText(
    "category_thumbnail",
    (text) => text !== "" && Schema.is(KickCategoryThumbnailSchema)(text),
  );
  const started = kickText(
    "started_at",
    (text) => text.length <= 100 && isProviderTimestamp(text),
  );
  const broadcaster = kickText(
    "broadcaster_username",
    (text) => text.length > 0 && text.length <= 200,
  );
  const profile = kickText(
    "broadcaster_profile_image",
    (text) => text !== "" && Schema.is(KickCategoryThumbnailSchema)(text),
  );
  return {
    ...(isLive === undefined
      ? {}
      : { isLive, live_observed_at: new Date(live!.observedAt).toISOString() }),
    ...(viewerCount === undefined
      ? {}
      : {
          viewerCount,
          viewer_count_observed_at: new Date(count!.observedAt).toISOString(),
        }),
    ...(text === undefined
      ? {}
      : {
          title: text,
          title_observed_at: new Date(title!.observedAt).toISOString(),
        }),
    live_status: isLive === undefined ? "unavailable" : "available",
    viewer_count_status:
      viewerCount === undefined ? "unavailable" : "available",
    title_status: text === undefined ? "unavailable" : "available",
    category_status: categoryName === undefined ? "unavailable" : "available",
    ...(categoryName === undefined
      ? {}
      : {
          categoryName,
          category_observed_at: new Date(category!.observedAt).toISOString(),
        }),
    ...(categoryId ? { categoryId: categoryId.value } : {}),
    ...(categoryThumbnail
      ? { categoryThumbnail: categoryThumbnail.value }
      : {}),
    ...(started
      ? {
          startedAt: new Date(Date.parse(started.value)).toISOString(),
          stream_start_observed_at: new Date(started.observedAt).toISOString(),
        }
      : {}),
    ...(broadcaster
      ? {
          broadcastUser: broadcaster.value,
          broadcastUsername: broadcaster.value,
          broadcaster_observed_at: new Date(
            broadcaster.observedAt,
          ).toISOString(),
        }
      : {}),
    ...(profile
      ? {
          broadcastUserProfileImage: profile.value,
          broadcaster_profile_observed_at: new Date(
            profile.observedAt,
          ).toISOString(),
        }
      : {}),
    stream_start_status: started ? "available" : "unavailable",
    broadcaster_context_status:
      broadcaster || profile ? "available" : "unavailable",
  } as const;
}
