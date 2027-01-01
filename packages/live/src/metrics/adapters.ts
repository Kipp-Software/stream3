import { providerFetch } from "@stream3/providers/testing-transport";
import {
  shareableProviderRead,
  type ProviderReads,
} from "@stream3/providers/shared-reads";
import * as Queue from "effect/Queue";
import {
  resetViewerContinuity,
  type PollingControl,
  type ViewerObservation,
} from "./polling.ts";
import * as Schema from "effect/Schema";
import {
  providerJson,
  ProviderError,
  providerRetryDelay,
} from "@stream3/providers/accounts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schedule from "effect/Schedule";
import * as Stream from "effect/Stream";
import * as Redacted from "effect/Redacted";
import * as Duration from "effect/Duration";
import { randomUUID } from "node:crypto";
import {
  type SourceConfig,
  type Activity,
  type MetricValue,
  customMetricValues,
  TwitchViewerPollingStreamsSchema,
  TwitchViewerPollingStreamSchema,
  KickCategoryThumbnailSchema,
  isProviderTimestamp,
  type PlatformEvent,
} from "@stream3/contracts";

import type { MetricBatch } from "./repository.ts";

import { SourceError } from "./errors.ts";

export type Credentials = {
  accessToken: Redacted.Redacted<string>;
  clientId?: string;
};
export type SourceMessage = {
  batches: MetricBatch[];
  errors: SourceError[];
  viewerObservation?: ViewerObservation;
};
// Polling, sockets, and webhook bridges all feed the same validated batches.
export interface MetricAdapter {
  readonly kind: SourceConfig["kind"];
  readonly messages: (
    config: SourceConfig,
    credentials: Credentials,
    control?: PollingControl,
  ) => Stream.Stream<SourceMessage, SourceError>;
}
export class MetricsHttp extends Context.Service<
  MetricsHttp,
  {
    readonly get: (
      url: string,
      headers: Record<string, string>,
      expectedStatus?: 200,
    ) => Effect.Effect<unknown, SourceError>;
  }
>()("stream3/MetricsHttp") {}
function providerSourceError(error: ProviderError) {
  return new SourceError({
    reason: [
      "quotaExceeded",
      "dailyLimitExceeded",
      "dailyLimitExceededUnreg",
    ].includes(error.reason)
      ? "quota"
      : error.reason === "invalid-response"
        ? "invalid-data"
        : error.status === 429
          ? "rate-limit"
          : error.status === 401
            ? "auth"
            : error.status === 403
              ? "permission"
              : error.status >= 500
                ? "network"
                : "configuration",
    message: error.message,
    retryAfterMs: error.retryAfterMs,
  });
}
export const sharedHttpLayer = (reads?: ProviderReads, fetch = providerFetch) =>
  Layer.succeed(
    MetricsHttp,
    MetricsHttp.of({
      get: (url, headers, expectedStatus) =>
        Effect.tryPromise({
          try: async (signal) => {
            if (reads && shareableProviderRead(url)) {
              try {
                const result = await reads.read({ url, headers, signal });
                if (
                  expectedStatus !== undefined &&
                  result.status !== expectedStatus
                )
                  throw new SourceError({
                    reason: "invalid-data",
                    message: "Unexpected provider response status",
                  });
                return result.body;
              } catch (error) {
                if (!(error instanceof ProviderError)) throw error;
                throw providerSourceError(error);
              }
            }
            if (
              new URL(url).origin === "https://www.googleapis.com" &&
              new URL(url).pathname.startsWith("/youtube/v3/")
            ) {
              try {
                return await providerJson(
                  url,
                  { headers },
                  signal,
                  undefined,
                  fetch,
                );
              } catch (error) {
                if (!(error instanceof ProviderError)) throw error;
                throw providerSourceError(error);
              }
            }
            const response = await fetch(url, {
              headers,
              signal,
              redirect: "error",
            });
            if (
              !response.ok ||
              (expectedStatus !== undefined &&
                response.status !== expectedStatus)
            ) {
              const delay = providerRetryDelay(url, response.headers);
              await response.body?.cancel();
              throw new SourceError({
                reason: response.ok
                  ? "invalid-data"
                  : response.status === 401
                    ? "auth"
                    : response.status === 403
                      ? "permission"
                      : response.status === 429
                        ? "rate-limit"
                        : response.status >= 500
                          ? "network"
                          : "configuration",
                message: `Source request failed (${response.status})`,
                retryAfterMs: delay,
              });
            }
            const reader = response.body?.getReader();
            if (!reader)
              throw new SourceError({
                reason: "invalid-data",
                message: "Source returned an empty response",
              });
            const decoder = new TextDecoder();
            let length = 0,
              text = "";
            try {
              while (true) {
                const chunk = await reader.read();
                if (chunk.done) break;
                length += chunk.value.length;
                if (length > 1000000)
                  throw new SourceError({
                    reason: "invalid-data",
                    message: "Source response exceeds 1 MB",
                  });
                text += decoder.decode(chunk.value, { stream: true });
              }
              text += decoder.decode();
              try {
                return JSON.parse(text) as unknown;
              } catch {
                throw new SourceError({
                  reason: "invalid-data",
                  message: "Source returned invalid JSON",
                });
              }
            } finally {
              await reader.cancel().catch(() => {});
            }
          },
          catch: (error) =>
            error instanceof SourceError
              ? error
              : new SourceError({
                  reason: "network",
                  message: "Source request could not complete",
                }),
        }).pipe(
          Effect.timeoutOrElse({
            duration: "10 seconds",
            orElse: () =>
              Effect.fail(
                new SourceError({
                  reason: "network",
                  message: "Source request timed out",
                }),
              ),
          }),
        ),
    }),
  );

export const httpLayer = sharedHttpLayer();

export class AdapterRegistry extends Context.Service<
  AdapterRegistry,
  {
    readonly get: (
      kind: SourceConfig["kind"],
    ) => Effect.Effect<MetricAdapter, SourceError>;
  }
>()("stream3/AdapterRegistry") {}
const record = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Expected an object");
  return value as Record<string, unknown>;
};
const array = (value: unknown): unknown[] => {
  if (!Array.isArray(value)) throw new Error("Expected a list");
  return value;
};
const numeric = (value: unknown): number | null => {
  if (value === undefined || value === null) return null;
  if (
    typeof value !== "number" &&
    !(typeof value === "string" && /^\d+$/.test(value))
  )
    throw new Error("Expected a numeric metric");
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 0)
    throw new Error("Invalid numeric metric");
  return n;
};
function mapValues(
  source: SourceConfig,
  fields: Record<string, unknown>,
): MetricBatch {
  const updates: { key: string; value: MetricValue }[] = [];
  for (const [key, value] of Object.entries(fields)) {
    if (
      value === undefined ||
      (key === "audienceStreamId" && source.kind !== "custom")
    )
      continue;
    if (
      !["number", "string", "boolean"].includes(typeof value) &&
      value !== null
    )
      throw new Error("Expected a scalar metric");
    updates.push({ key: `${source.id}.${key}`, value: value as MetricValue });
  }
  return {
    id: randomUUID(),
    sourceId: source.id,
    observedAt: Date.now(),
    ...(source.kind !== "custom" &&
    typeof fields.audienceStreamId === "string" &&
    fields.audienceStreamId
      ? { audienceStreamId: fields.audienceStreamId }
      : {}),
    origin: "api",
    updates,
  };
}
type Endpoint = {
  name: string;
  url: string;
  expectedStatus?: 200;
  verifyUrl?: string;
  verify?: (input: unknown) => void;
  parse: (input: unknown) => Record<string, unknown>;
};
function endpoints(source: SourceConfig): Endpoint[] {
  const id = encodeURIComponent(source.accountId),
    resource = encodeURIComponent(source.resourceId ?? "");
  const selected: Endpoint[] = [];
  const add = (
    capability: SourceConfig["capabilities"][number],
    endpoint: Endpoint,
  ) => {
    if (source.capabilities.includes(capability)) selected.push(endpoint);
  };
  if (source.kind === "twitch") {
    add("channel", {
      name: "channel",
      url: `https://api.twitch.tv/helix/channels?broadcaster_id=${id}`,
      parse: (input) => {
        const c = record(array(record(input).data)[0]);
        return { title: c.title, category: c.game_name };
      },
    });
    add("viewers", {
      name: "viewers",
      url: `https://api.twitch.tv/helix/streams?user_id=${id}&first=1`,
      expectedStatus: 200,
      parse: (input) => {
        const { data } = Schema.decodeUnknownSync(
          TwitchViewerPollingStreamsSchema,
        )(input);
        const stream = data[0];
        if (!stream) return { viewers: 0, is_live: false };
        if (stream.user_id !== source.accountId)
          throw new Error("Stream belongs to another account");
        return {
          audienceStreamId: stream.id,
          viewers: stream.viewer_count,
          is_live: true,
          title: stream.title,
          category: stream.game_name,
        };
      },
    });
    add("subscriptions", {
      name: "subscriptions",
      url: `https://api.twitch.tv/helix/subscriptions?broadcaster_id=${id}&first=1`,
      parse: (input) => {
        const r = record(input);
        return {
          subscriptions: numeric(r.total),
          subscription_points: numeric(r.points),
        };
      },
    });
    add("followers", {
      name: "followers",
      url: `https://api.twitch.tv/helix/channels/followers?broadcaster_id=${id}&first=1`,
      parse: (input) => ({ followers: numeric(record(input).total) }),
    });
  }
  if (source.kind === "youtube") {
    add("channel", {
      name: "channel",
      url: `https://www.googleapis.com/youtube/v3/channels?part=statistics,snippet&id=${id}`,
      parse: (input) => {
        const c = record(array(record(input).items)[0]),
          stats = record(c.statistics);
        return {
          subscribers:
            stats.hiddenSubscriberCount === true
              ? null
              : numeric(stats.subscriberCount),
          views: numeric(stats.viewCount),
          videos: numeric(stats.videoCount),
        };
      },
    });
    if (resource)
      add("viewers", {
        name: "viewers",
        url: `https://www.googleapis.com/youtube/v3/videos?part=statistics,snippet,liveStreamingDetails&id=${resource}`,
        parse: (input) => {
          const video = record(array(record(input).items)[0]);
          if (record(video.snippet).channelId !== source.accountId)
            throw new Error("Video does not belong to the configured channel");
          const stats = record(video.statistics),
            live = video.liveStreamingDetails
              ? record(video.liveStreamingDetails)
              : {};
          return {
            title: record(video.snippet).title,
            viewers: live.actualEndTime ? 0 : numeric(live.concurrentViewers),
            is_live: live.actualStartTime ? !live.actualEndTime : false,
            video_views: numeric(stats.viewCount),
            likes: numeric(stats.likeCount),
            comments: numeric(stats.commentCount),
          };
        },
      });
    add("members", {
      name: "members",
      verifyUrl:
        "https://www.googleapis.com/youtube/v3/channels?part=id&mine=true",
      verify: (input) => {
        if (record(array(record(input).items)[0]).id !== source.accountId)
          throw new Error("Membership token belongs to a different channel");
      },
      url: "https://www.googleapis.com/youtube/v3/members?part=snippet&mode=all_current&maxResults=1",
      parse: (input) => {
        const r = record(input);
        return { members: numeric(record(r.pageInfo).totalResults) };
      },
    });
  }
  if (source.kind === "kick" && source.capabilities.length)
    selected.push({
      name: "channel",
      url: `https://api.kick.com/public/v1/channels?broadcaster_user_id=${id}`,
      parse: (input) => {
        const channels = array(record(input).data);
        if (channels.length !== 1)
          throw new Error("Kick channel response is ambiguous or missing");
        const c = record(channels[0]);
        if (String(numeric(c.broadcaster_user_id)) !== source.accountId)
          throw new Error("Kick channel response belongs to another account");
        const stream = c.stream ? record(c.stream) : {};
        if (
          source.capabilities.includes("viewers") &&
          typeof stream.is_live !== "boolean"
        )
          throw new Error(
            "Kick channel response requires an explicit live state",
          );
        const fields: Record<string, unknown> = {};
        if (source.capabilities.includes("channel"))
          Object.assign(fields, {
            title: c.stream_title,
            category: c.category ? record(c.category).name : undefined,
            category_id:
              c.category &&
              Number.isSafeInteger(record(c.category).id) &&
              Number(record(c.category).id) > 0
                ? String(record(c.category).id)
                : "",
            category_thumbnail:
              c.category &&
              Schema.is(KickCategoryThumbnailSchema)(
                record(c.category).thumbnail,
              )
                ? record(c.category).thumbnail
                : "",
            started_at:
              typeof stream.start_time === "string" &&
              isProviderTimestamp(stream.start_time)
                ? stream.start_time
                : "",
          });
        if (
          source.capabilities.includes("viewers") &&
          numeric(stream.viewer_count) === null
        )
          throw new Error("Kick channel response requires a viewer count");
        if (source.capabilities.includes("viewers"))
          Object.assign(fields, {
            viewers: numeric(stream.viewer_count),
            is_live: stream.is_live,
            audienceStreamId:
              typeof stream.start_time === "string" &&
              isProviderTimestamp(stream.start_time)
                ? new Date(stream.start_time).toISOString()
                : undefined,
          });
        if (source.capabilities.includes("subscriptions"))
          Object.assign(fields, {
            subscriptions:
              c.active_subscribers_count === undefined
                ? undefined
                : numeric(c.active_subscribers_count),
            gifted_subscriptions:
              c.active_gifted_subscribers_count === undefined
                ? undefined
                : numeric(c.active_gifted_subscribers_count),
            canceled_subscriptions:
              c.canceled_subscribers_count === undefined
                ? undefined
                : numeric(c.canceled_subscribers_count),
          });
        return fields;
      },
    });
  if (source.kind === "custom")
    selected.push({
      name: "custom",
      url: source.url!,
      parse: (input) => {
        return customMetricValues(source, input);
      },
    });
  return selected;
}
export function adapterLayer(
  extra: MetricAdapter[] = [],
  now: () => number = Date.now,
) {
  return Layer.effect(
    AdapterRegistry,
    Effect.gen(function* () {
      const http = yield* MetricsHttp;
      const adapters: MetricAdapter[] = [
        "twitch",
        "youtube",
        "kick",
        "custom",
      ].map((kind) => ({
        kind: kind as SourceConfig["kind"],
        messages: (source, credentials, control) => {
          const blocked = new Map<string, SourceError>();
          // A stream is scoped to one source/account and immutable credential set.
          const verified = new Set<string>();
          const requests = endpoints(source);
          const managed =
            control && (source.kind === "twitch" || source.kind === "kick");
          if (managed && source.kind === "twitch")
            requests.sort(
              (a, b) =>
                Number(b.name === "viewers") - Number(a.name === "viewers"),
            );
          let nextViewers = 0,
            lastTotals = -Infinity,
            metadataLoaded = false,
            first = true;
          let revision = control?.revision;

          const tick = Effect.gen(function* () {
            const result: SourceMessage = { batches: [], errors: [] };
            const accessToken = Redacted.value(credentials.accessToken);
            if (source.kind !== "custom" && !accessToken)
              return yield* Effect.fail(
                new SourceError({
                  reason: "auth",
                  message: "Connect this account to provide an access token",
                }),
              );
            if (source.kind === "twitch" && !credentials.clientId)
              return yield* Effect.fail(
                new SourceError({
                  reason: "configuration",
                  message: "Twitch requires an application client ID",
                }),
              );
            const headers: Record<string, string> = accessToken
              ? { Authorization: `Bearer ${accessToken}` }
              : {};
            if (source.kind === "twitch")
              headers["Client-Id"] = credentials.clientId!;
            if (managed && revision !== control.revision) {
              revision = control.revision;
              nextViewers = 0;
            }
            const requestRevision = control?.revision;
            const viewerContinuity = control?.viewers?.continuity;
            const totalsRevision = control?.totalsRevision;
            for (const endpoint of requests) {
              if (managed) {
                if (requestRevision !== control.revision) break;
                const offline = control.state === "offline";
                if (
                  offline &&
                  control.healthy &&
                  (source.kind === "kick" ||
                    endpoint.name !== "channel" ||
                    metadataLoaded)
                )
                  continue;
                if (
                  endpoint.name === "channel" &&
                  source.kind === "twitch" &&
                  source.capabilities.includes("viewers") &&
                  (metadataLoaded || control.state === "live")
                )
                  continue;
                if (
                  ["followers", "subscriptions"].includes(endpoint.name) &&
                  (control.state !== "live" ||
                    now() < lastTotals + (control.totalsDirty ? 60000 : 600000))
                )
                  continue;
                if (
                  (endpoint.name === "viewers" || source.kind === "kick") &&
                  now() < nextViewers
                )
                  continue;
              }
              if (blocked.has(endpoint.name)) {
                result.errors.push(blocked.get(endpoint.name)!);
                continue;
              }
              const request =
                endpoint.verifyUrl && !verified.has(endpoint.name)
                  ? http.get(endpoint.verifyUrl, headers).pipe(
                      Effect.flatMap((input) =>
                        Effect.try({
                          try: () => endpoint.verify!(input),
                          catch: () =>
                            new SourceError({
                              reason: "configuration",
                              message:
                                "Membership access does not match the configured YouTube channel",
                            }),
                        }),
                      ),
                      Effect.tap(() =>
                        Effect.sync(() => {
                          verified.add(endpoint.name);
                        }),
                      ),
                      Effect.flatMap(() =>
                        http.get(
                          endpoint.url,
                          headers,
                          endpoint.expectedStatus,
                        ),
                      ),
                    )
                  : http.get(endpoint.url, headers, endpoint.expectedStatus);
              const task = request.pipe(
                Effect.retry({
                  times: 2,
                  while: (e) =>
                    e.reason === "network" || e.reason === "rate-limit",
                  schedule: Schedule.exponential("1 second").pipe(
                    Schedule.jittered,
                    Schedule.modifyDelay(({ duration, input }) =>
                      Effect.succeed(
                        Math.max(
                          Math.min(Duration.toMillis(duration), 30000),
                          input instanceof SourceError
                            ? (input.retryAfterMs ?? 0)
                            : 0,
                        ),
                      ),
                    ),
                  ),
                }),
                Effect.flatMap((input) =>
                  Effect.try({
                    try: () => mapValues(source, endpoint.parse(input)),
                    catch: (error) =>
                      new SourceError({
                        reason: "invalid-data",
                        message:
                          source.kind === "custom" && error instanceof Error
                            ? error.message
                            : `Invalid ${endpoint.name} response`,
                      }),
                  }),
                ),
                Effect.map((batch) => {
                  // A stream transition received during a request wins over that response.
                  if (managed && requestRevision !== control.revision) return;
                  if (managed) {
                    const live = batch.updates.find(
                      (update) => update.key === `${source.id}.is_live`,
                    )?.value;
                    if (typeof live === "boolean") {
                      if (
                        !live &&
                        control.state === "live" &&
                        now() - control.observedAt < 60000
                      ) {
                        nextViewers = now() + source.intervalMs;
                        return;
                      }
                      control.state = live ? "live" : "offline";
                      nextViewers = now() + (live ? source.intervalMs : 300000);
                      if (live || source.kind === "kick") metadataLoaded = true;
                    }
                    if (endpoint.name === "channel") metadataLoaded = true;
                  }
                  if (
                    (source.kind === "kick" || endpoint.name === "viewers") &&
                    source.capabilities.includes("viewers") &&
                    requestRevision !== undefined &&
                    viewerContinuity !== undefined
                  )
                    result.viewerObservation = {
                      batchId: batch.id,
                      requestRevision,
                      continuity: viewerContinuity,
                    };
                  result.batches.push(batch);
                }),
                Effect.catchTag("SourceError", (error) =>
                  Effect.sync(() => {
                    if (
                      managed &&
                      source.kind === "twitch" &&
                      endpoint.name === "viewers"
                    )
                      resetViewerContinuity(control);
                    if (
                      error.reason === "auth" ||
                      error.reason === "permission" ||
                      error.reason === "configuration"
                    )
                      blocked.set(endpoint.name, error);
                    result.errors.push(error);
                  }),
                ),
              );
              yield* task;
            }
            if (
              managed &&
              result.batches.some((batch) =>
                batch.updates.some(
                  (update) =>
                    update.key === `${source.id}.followers` ||
                    update.key === `${source.id}.subscriptions`,
                ),
              )
            ) {
              lastTotals = now();
              if (totalsRevision === control.totalsRevision)
                control.totalsDirty = false;
            }
            if (!requests.length)
              result.errors.push(
                new SourceError({
                  reason: "configuration",
                  message:
                    "Select an available capability (YouTube viewers also requires a video ID)",
                }),
              );
            return result;
          });
          if (managed)
            return Stream.fromEffectRepeat(
              Effect.gen(function* () {
                if (!first) {
                  const delay =
                    control.state === "offline" ? 300000 : source.intervalMs;
                  yield* Effect.raceFirst(
                    Queue.take(control.wake),
                    control.state === "offline" && control.healthy
                      ? Effect.never
                      : Effect.sleep(delay),
                  );
                }
                first = false;
                return yield* tick;
              }),
            );
          return Stream.fromEffectSchedule(
            tick,
            Schedule.spaced(source.intervalMs),
          );
        },
      }));
      const registry = new Map(
        [...adapters, ...extra].map((adapter) => [adapter.kind, adapter]),
      );
      return AdapterRegistry.of({
        get: (kind) =>
          registry.has(kind)
            ? Effect.succeed(registry.get(kind)!)
            : Effect.fail(
                new SourceError({
                  reason: "configuration",
                  message: "Unsupported source kind",
                }),
              ),
      });
    }),
  );
}

// Accept native events from an authenticated, signature-verified bridge. Keep all safe scalar
// fields, plus a durable event counter; active membership totals remain authoritative gauges.
export function eventBatch(
  event: PlatformEvent,
  custom?: Pick<Activity, "fields" | "structuredFields">,
  projection: "fields" | "counter" = "fields",
): MetricBatch {
  if (
    !event.id ||
    !event.sourceId ||
    !/^[a-zA-Z][a-zA-Z0-9_.-]{0,119}$/.test(event.type)
  )
    throw new Error("Invalid event identity or type");
  if (projection === "fields" && JSON.stringify(event.payload).length > 64000)
    throw new Error("Event payload exceeds 64 KB");
  const type = event.type.toLowerCase().replace(/[.-]/g, "_");
  const prefix = `${event.sourceId}.event.${type}`;
  const updates: {
    key: string;
    value: MetricValue;
    operation?: "increment";
  }[] = [
    {
      key: `${event.sourceId}.events.${type}.count`,
      value: 1,
      operation: "increment",
    },
  ];
  // Counter-only owners validate and retain their complete payload in the source journal.
  if (projection === "counter")
    return {
      id: event.id,
      sourceId: event.sourceId,
      observedAt: event.observedAt,
      origin: "event",
      updates,
    };
  const flatten = (value: unknown, path: string, depth: number) => {
    if (depth > 8 || updates.length > 165)
      throw new Error("Event has too many fields or levels");
    // Null raw fields have no stable scalar type (e.g. anonymous user names).
    // Keep them in the journal; normalized last-event fields explicitly clear missing values.
    if (value === null) return;
    if (["number", "string", "boolean"].includes(typeof value)) {
      updates.push({ key: path, value: value as MetricValue });
      return;
    }
    // Lists stay in the bounded event journal; avoid unbounded metric cardinality per recipient.
    if (Array.isArray(value)) {
      updates.push({ key: `${path}.count`, value: value.length });
      return;
    }
    for (const [key, child] of Object.entries(record(value))) {
      if (
        !/^[a-zA-Z][a-zA-Z0-9_]*$/.test(key) ||
        /token|password|secret|stream_key|^key$/i.test(key)
      )
        continue;
      flatten(child, `${path}.${key.toLowerCase()}`, depth + 1);
    }
  };
  if (custom) {
    for (const [key, value] of Object.entries(custom.fields ?? {}))
      if (value !== null) updates.push({ key: `${prefix}.${key}`, value });
    for (const [key, value] of Object.entries(custom.structuredFields ?? {}))
      if (Array.isArray(value))
        updates.push({ key: `${prefix}.${key}.count`, value: value.length });
  } else flatten(event.payload, prefix, 0);
  // Project authoritative lifecycle/metadata events into the shared metric names.
  const payload = record(event.payload);
  if (event.sourceId === "twitch" || event.sourceId === "kick") {
    const set = (key: string, value: unknown) => {
      if (
        typeof value === "string" ||
        typeof value === "boolean" ||
        typeof value === "number"
      )
        updates.push({ key: `${event.sourceId}.${key}`, value });
    };
    const live =
      event.type === "stream.online"
        ? true
        : event.type === "stream.offline"
          ? false
          : event.type === "livestream.status.updated"
            ? payload.is_live
            : undefined;
    if (typeof live === "boolean") {
      set("is_live", live);
      if (!live) set("viewers", 0);
    }
    if (event.type === "channel.update") {
      set("title", payload.title);
      set("category", payload.category_name);
    }
    if (event.type === "livestream.metadata.updated") {
      const metadata = record(payload.metadata);
      set("title", metadata.title);
      set("category", record(metadata.category).name);
      if (event.sourceId === "kick") {
        const id = record(metadata.category).id;
        set(
          "category_id",
          typeof id === "number" && Number.isSafeInteger(id) && id > 0
            ? String(id)
            : "",
        );
        set(
          "category_thumbnail",
          Schema.is(KickCategoryThumbnailSchema)(
            record(metadata.category).thumbnail,
          )
            ? record(metadata.category).thumbnail
            : "",
        );
      }
    }
    if (
      event.sourceId === "kick" &&
      (event.type === "livestream.status.updated" ||
        event.type === "livestream.metadata.updated")
    ) {
      const broadcaster = record(payload.broadcaster);
      set("broadcaster_username", broadcaster.username);
      set(
        "broadcaster_profile_image",
        Schema.is(KickCategoryThumbnailSchema)(broadcaster.profile_picture)
          ? broadcaster.profile_picture
          : "",
      );
      if (event.type === "livestream.status.updated") {
        set("title", payload.title);
        set(
          "started_at",
          typeof payload.started_at === "string" &&
            isProviderTimestamp(payload.started_at)
            ? payload.started_at
            : "",
        );
      }
    }
  }
  return {
    id: event.id,
    sourceId: event.sourceId,
    observedAt: event.observedAt,
    origin: "event",
    ...(event.type === "stream.online" &&
    Schema.is(TwitchViewerPollingStreamSchema.fields.id)(payload.id)
      ? { audienceStreamId: payload.id }
      : {}),
    ...(event.type === "livestream.status.updated" &&
    typeof payload.started_at === "string" &&
    isProviderTimestamp(payload.started_at)
      ? { audienceStreamId: new Date(payload.started_at).toISOString() }
      : {}),
    updates,
  };
}
