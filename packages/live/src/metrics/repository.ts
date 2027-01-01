import { appendDeveloperSupporterEvent } from "../developer/supporter-events.ts";
import {
  appendDeveloperWebhookEvent,
  type MetricPublisher,
} from "../developer/webhook-events.ts";
import { deselectAudienceVideo, observeAudienceStream } from "../audience.ts";
import { webhookFingerprint } from "@stream3/providers/webhooks";
import { enrichKickActivity } from "../kick-user-context.ts";
import {
  observeYoutubeGift,
  type YoutubeGiftAdmission,
} from "./youtube-gifts.ts";
import * as YoutubeBroadcasts from "./youtube-broadcasts.ts";
import {
  youtubeChatMessageInput,
  youtubeChatMessageContext,
  validateYoutubeChatOrigin,
  checkYoutubeChatMessageReceiptCapacity,
  type YoutubeChatMessageAdmission,
} from "./youtube-chat-message.ts";
import {
  youtubeModerationInput,
  type YoutubeModerationAdmission,
} from "./youtube-moderation.ts";
import {
  youtubeModeInput,
  type YoutubeModeAdmission,
} from "./youtube-modes.ts";
import {
  observeYoutubePoll,
  type YoutubePollAdmission,
} from "./youtube-polls.ts";
import {
  youtubeMembershipInput,
  type YoutubeMembershipAdmission,
} from "./youtube-memberships.ts";
import {
  youtubeSupportInput,
  type YoutubeSupportAdmission,
} from "./youtube-support.ts";
import { observeTwitchParticipation } from "../twitch-participation.ts";
import { observeTwitchChannelMetadata } from "./channel-metadata.ts";
import {
  observeTwitchLatestSubscriber,
  readTwitchLatestSubscriber,
  validateTwitchLatestSubscriber,
  type TwitchLatestSubscriberAdmission,
} from "./twitch-latest-subscriber.ts";
import * as TwitchSubCounter from "../twitch-sub-counter.ts";
import { observeKickFollow } from "./kick-follow.ts";
import {
  hypeTrainStatus,
  resetHypeTrain,
  observeHypeTrain,
} from "./hype-train.ts";
import { observeRewardRedemption } from "../accounts/reward-counters.ts";
import {
  enrichKickMetadata,
  KickMetadataStateSchema,
} from "./kick-metadata.ts";
import { createHash, randomUUID } from "node:crypto";
import {
  youtubeModerationIdentityByteLimit,
  type PlatformEvent,
  type AutomationInput,
  AutomationInputSchema,
  type Activity,
  normalizeCustomActivity,
  defaultSources,
  defaultVariables,
  platformMetrics,
  metricKeyPattern,
  type ApiInput,
  validateVariables,
  createVariableEvaluator,
  parseMetricSample,
  type SourceConfig,
  type SourceHealth,
  type MetricDefinition,
  type MetricReading,
  type MetricsSnapshot,
  type YoutubeBroadcastMonitoringStatus,
  webhookReplayWindow,
} from "@stream3/contracts";
import { workflow, PersistenceError } from "@stream3/workflows";
import {
  and,
  count,
  desc,
  eq,
  inArray,
  lt,
  ne,
  notInArray,
  sql,
} from "drizzle-orm";
import {
  metricSources,
  metrics,
  variables,
  metricReceipts,
  youtubeChatMessageReceiptPrefix,
  latestCustomEvents,
  metricEvents,
  kickFollowSeen,
} from "../event-schema.ts";
import { evaluateAlertThresholds, hasThreshold } from "../alert-thresholds.ts";
import { loadSnapshot, readSources } from "./snapshot.ts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";

import type { EventResources } from "../event-resources.ts";
import {
  AutomationInputAdmissionError,
  type ActivityBatch,
} from "../activity-journal.ts";
import { RequestError } from "@stream3/workflows/errors";
import { MetricsError } from "./errors.ts";
import { eventBatch } from "./adapters.ts";
import { activityMetrics, normalizeEvent } from "./events.ts";

// Only provider adapters supply stream identity. The public ingest route omits it.
export type MetricBatch = ApiInput<"/api/metrics/ingest"> & {
  readonly audienceStreamId?: string;
};
export type SourceRecord = SourceConfig & SourceHealth;
const metricFreshness = (source: SourceConfig, key: string) =>
  source.kind === "twitch" &&
  ["followers", "subscriptions", "subscription_points"].some(
    (name) => key === `${source.id}.${name}`,
  )
    ? Math.max(source.intervalMs * 3, 1800000)
    : source.intervalMs * 3;

const isEventMetric = (reading: MetricReading, sourceId: string) =>
  reading.origin === "event" &&
  ["event", "events", "observed", "last"].some((prefix) =>
    reading.key.startsWith(`${sourceId}.${prefix}.`),
  );
type YoutubeAdmission = {
  target: { kind: "selected" | "monitored"; broadcastId: string };
} & (
  | {
      kind: "youtubeSupport";
      activity: Activity;
      data: YoutubeSupportAdmission;
    }
  | { kind: "youtubeGift"; activity: Activity; data: YoutubeGiftAdmission }
  | {
      kind: "youtubeMembership";
      activity?: Activity;
      data: YoutubeMembershipAdmission;
    }
  | { kind: "youtubePoll"; data: YoutubePollAdmission }
  | { kind: "youtubeMode"; data: YoutubeModeAdmission }
  | { kind: "youtubeModeration"; data: YoutubeModerationAdmission }
  | { kind: "youtubeChatMessage"; data: YoutubeChatMessageAdmission }
);

export type MetricEventAdmission = {
  accountId: string;
  isCurrent: () => boolean;
  reconcileOnly?: boolean;
} & (
  | YoutubeAdmission
  | {
      kind: "activity" | "nativeFollow" | "nativeReward" | "nativePowerUp";
      activity: Activity;
    }
  | {
      kind: "twitchLatestSubscriber";
      activity: Activity;
      data: TwitchLatestSubscriberAdmission;
    }
  | {
      kind: "hypeTrain";
      activity: Activity;
      data: { generation: string | null };
    }
  | { kind: "channelMetadata"; activity: Activity; data: { epoch: string } }
  | { kind: "metadata"; data: { continuity: string } }
);
export type MetricBatchAdmission = {
  accountId: string;
  isCurrent: () => boolean;
  input?: AutomationInput;
  deadline: number;
  youtubeBroadcast?: {
    frame: YoutubeBroadcasts.YoutubeBroadcastFrame;
    selectedId?: string;
    metricError?: string;
  };
};
export class MetricsRepository extends Context.Service<
  MetricsRepository,
  {
    readonly twitchSubCounterStatus: (
      accountId: string,
      current?: () => boolean,
    ) => Effect.Effect<
      Effect.Success<ReturnType<typeof TwitchSubCounter.readTwitchSubCounter>>,
      MetricsError
    >;
    readonly configureTwitchSubCounter: (
      input: Parameters<typeof TwitchSubCounter.configureTwitchSubCounter>[1],
      current: () => boolean,
    ) => Effect.Effect<
      Effect.Success<
        ReturnType<typeof TwitchSubCounter.configureTwitchSubCounter>
      >,
      MetricsError
    >;
    readonly prepareTwitchSubCounterSet: (
      accountId: string,
      count: number,
      current: () => boolean,
    ) => Effect.Effect<
      Effect.Success<
        ReturnType<typeof TwitchSubCounter.prepareTwitchSubCounterSet>
      >,
      MetricsError
    >;
    readonly setTwitchSubCounter: (
      plan: Parameters<typeof TwitchSubCounter.setTwitchSubCounter>[1],
      current: () => boolean,
    ) => Effect.Effect<
      Effect.Success<ReturnType<typeof TwitchSubCounter.setTwitchSubCounter>>,
      MetricsError
    >;
    readonly latestTwitchSubscriber: (
      accountId: string,
      current?: () => boolean,
    ) => Effect.Effect<
      Effect.Success<ReturnType<typeof readTwitchLatestSubscriber>>,
      MetricsError
    >;
    readonly youtubeBroadcastStatus: (
      accountId: string,
    ) => ReturnType<typeof YoutubeBroadcasts.readStatus>;
    readonly youtubeBroadcastPlan: (
      accountId: string,
    ) => ReturnType<typeof YoutubeBroadcasts.readPlan>;
    readonly youtubeBroadcastChange: (
      change: YoutubeBroadcasts.YoutubeBroadcastConfigurationChange,
      authority: YoutubeBroadcasts.YoutubeBroadcastAuthority,
    ) => Effect.Effect<YoutubeBroadcastMonitoringStatus, MetricsError>;
    readonly youtubeBroadcastGap: (
      accountId: string,
      authority: YoutubeBroadcasts.YoutubeBroadcastAuthority,
      error?: string,
    ) => Effect.Effect<void, MetricsError>;
    readonly youtubeBroadcastRetire: (
      accountId: string,
      reason: Parameters<typeof YoutubeBroadcasts.retire>[2],
      authority: YoutubeBroadcasts.YoutubeBroadcastAuthority,
    ) => Effect.Effect<void, MetricsError>;
    readonly hypeTrainStatus: (accountId: string) => Effect.Effect<
      {
        accountId: string;
        retainedCount: number;
        installationCount: number;
        limit: 1024;
        generation: string | null;
      },
      MetricsError
    >;
    readonly resetHypeTrain: (
      accountId: string,
      generation: string | null,
      isCurrent: () => boolean,
      scope?: "account" | "all",
    ) => Effect.Effect<{ reset: true; generation: string }, MetricsError>;
    readonly snapshot: Effect.Effect<MetricsSnapshot, MetricsError>;
    readonly sources: Effect.Effect<SourceRecord[], MetricsError>;
    readonly configure: (
      source: SourceConfig,
    ) => Effect.Effect<SourceConfig, MetricsError>;
    readonly remove: (id: string) => Effect.Effect<void, MetricsError>;
    readonly health: (
      id: string,
      health: SourceHealth,
    ) => Effect.Effect<void, MetricsError>;
    readonly ingest: (
      input:
        | {
            kind: "batch";
            batch: MetricBatch;
            admission?: MetricBatchAdmission;
          }
        | {
            kind: "event";
            event: PlatformEvent;
            admission?: MetricEventAdmission;
            publisher?: MetricPublisher;
          },
    ) => Effect.Effect<
      {
        duplicate: boolean;
        accepted?: boolean;
      },
      MetricsError
    >;
    readonly variables: (input: unknown) => Effect.Effect<void, MetricsError>;
  }
>()("stream3/MetricsRepository") {}

export function repositoryLayer(
  store: EventResources,
  changed: () => void,
  now = Date.now,
  webhookSourceChanged?: () => void,
) {
  return Layer.effect(
    MetricsRepository,
    Effect.suspend(() =>
      workflow(
        Effect.gen(function* () {
          const db = store.orm;
          const followEpoch = randomUUID();
          // One repository lifetime owns this transient trigger state. Prune once,
          // in the same serialized owner used for subsequent activity admission.
          yield* store.events.transaction(() =>
            db
              .delete(kickFollowSeen)
              .where(ne(kickFollowSeen.epoch, followEpoch))
              .run(),
          );
          yield* store.events.transaction((draft) =>
            workflow(
              Effect.gen(function* () {
                const recovered = yield* YoutubeBroadcasts.recover(db, now());
                yield* draft.stageInputs(recovered.inputs);
              }),
            ),
          );
          const readSource = (id: string) =>
            db
              .select({ json: metricSources.json })
              .from(metricSources)
              .where(eq(metricSources.id, id))
              .get()
              .pipe(Effect.map((row) => row?.json));
          const writeSource = (source: SourceRecord) =>
            db
              .insert(metricSources)
              .values({ id: source.id, json: source })
              .onConflictDoUpdate({
                target: metricSources.id,
                set: { json: source },
              });
          const writeMetric = (metric: MetricReading) =>
            db
              .insert(metrics)
              .values({ key: metric.key, json: metric })
              .onConflictDoUpdate({
                target: metrics.key,
                set: { json: metric },
              });
          const sourceMatches = (id: string) =>
            sql`json_extract(${metrics.json}, '$.sourceId') = ${id}`;
          const clearSource = (id: string) =>
            workflow(
              Effect.gen(function* () {
                yield* db.delete(metrics).where(sourceMatches(id)).run();
                yield* db
                  .update(metricSources)
                  .set({ kickMetadata: null })
                  .where(eq(metricSources.id, id))
                  .run();
                // Managed durable intake can redeliver accepted events after account/resource changes.
                // Keep time-bounded receipts so reconfiguration cannot replay accepted actions.
                if (id !== "kick" && id !== "youtube" && id !== "twitch")
                  yield* db
                    .delete(metricReceipts)
                    .where(eq(metricReceipts.source, id))
                    .run();
                yield* db
                  .delete(latestCustomEvents)
                  .where(eq(latestCustomEvents.source, id));
                yield* db
                  .delete(metricEvents)
                  .where(eq(metricEvents.source, id))
                  .run();
              }),
            );
          // Both callers supply distinct keys, bounded by the sample or batch limit.
          const readingsForWrite = Effect.fn(function* (
            keys: readonly string[],
          ) {
            const rows = yield* db
              .select()
              .from(metrics)
              .where(inArray(metrics.key, keys));
            const added = keys.length - rows.length;
            if (added) {
              const [total] = yield* db
                .select({ value: count() })
                .from(metrics);
              if (total.value + added > 10000)
                throw new RequestError(
                  "Metric registry limit reached (10,000 keys)",
                );
            }
            return new Map(rows.map((row) => [row.key, row.json]));
          });
          const initSource = (source: SourceConfig) =>
            workflow(
              Effect.gen(function* () {
                yield* writeSource({
                  ...source,
                  status: source.enabled ? "disconnected" : "disabled",
                  error: null,
                  updatedAt: now(),
                });
                if (source.kind === "custom" && source.sample) {
                  const fields = parseMetricSample(source.sample);
                  const declared = new Set(
                    fields.map((field) => `${source.id}.${field.key}`),
                  );
                  // The saved sample owns the registry.
                  // Event-derived readings belong to the event journal rather than the response sample.
                  for (const row of yield* db
                    .select()
                    .from(metrics)
                    .where(sourceMatches(source.id))
                    .all()) {
                    const reading = row.json;
                    if (
                      !declared.has(row.key) &&
                      !isEventMetric(reading, source.id)
                    )
                      yield* db
                        .delete(metrics)
                        .where(eq(metrics.key, row.key))
                        .run();
                  }
                  const existing = yield* readingsForWrite([...declared]);
                  for (const field of fields) {
                    const key = `${source.id}.${field.key}`;
                    const previous = existing.get(key);
                    if (previous?.type === field.type) continue;
                    yield* writeMetric({
                      key,
                      sourceId: source.id,
                      label: field.path.join("."),
                      type: field.type,
                      semantics: field.type === "number" ? "gauge" : "field",
                      unit: "",
                      value: null,
                      observedAt: 0,
                      receivedAt: 0,
                      staleAfterMs: source.intervalMs * 3,
                      status: "unavailable",
                      origin: "api",
                    });
                  }
                }
                if (source.kind !== "custom")
                  for (const definition of platformMetrics[source.kind]) {
                    const key = `${source.id}.${definition.key}`;
                    if (
                      !(yield* db
                        .select({ key: metrics.key })
                        .from(metrics)
                        .where(eq(metrics.key, key))
                        .get())
                    )
                      yield* writeMetric({
                        ...definition,
                        key,
                        sourceId: source.id,
                        value: null,
                        observedAt: 0,
                        receivedAt: 0,
                        staleAfterMs: source.intervalMs * 3,
                        status: "unavailable",
                        origin: "api",
                      });
                  }
              }),
            );
          // Seed missing defaults and new definitions without replacing observations.
          // No stored source can inherit a healthy connection across restart.
          const saved = yield* readSources(db);
          for (const source of defaultSources)
            if (!saved.some((item) => item.id === source.id))
              yield* initSource(source);
          for (const source of saved) yield* initSource(source);
          yield* db
            .insert(variables)
            .values({
              id: 1,
              json: defaultVariables,
            })
            .onConflictDoNothing()
            .run();
          const attempt = <A, E, R>(f: () => Effect.Effect<A, E, R>) =>
            Effect.suspend(f).pipe(
              Effect.mapError(
                (error) =>
                  new MetricsError({
                    message: String(error),
                    ...(error instanceof PersistenceError
                      ? { persistence: true as const }
                      : {}),
                    ...((error instanceof PersistenceError &&
                      error.retryable === true) ||
                    (error instanceof RequestError && error.status === 503)
                      ? { retryable: true }
                      : {}),
                    ...(error instanceof AutomationInputAdmissionError
                      ? { admissionReason: error.reason }
                      : {}),
                  }),
              ),
            );
          const evaluateVariables = createVariableEvaluator();
          // Cold reads and writes share the journal permit. Only successful
          // commits publish new snapshots, and reads never trigger alerts.
          let cached:
            | Effect.Success<ReturnType<typeof loadSnapshot>>
            | undefined;
          const committed = () =>
            cached && now() < cached.until ? cached.snapshot : undefined;
          const refresh = (draft: ActivityBatch, evaluateAlerts: boolean) =>
            workflow(
              Effect.gen(function* () {
                const at = now();
                const next = yield* loadSnapshot(db, at, evaluateVariables);
                if (evaluateAlerts)
                  yield* evaluateAlertThresholds(
                    store,
                    next.snapshot,
                    at,
                    draft,
                  );
                yield* draft.project(() => {
                  cached = next;
                });
                return next.snapshot;
              }),
            );
          const snapshot = () => {
            const current = committed();
            if (current) return Effect.succeed(current);
            return store.events.transaction((draft) => {
              // A concurrent writer or another cold reader may have refreshed it.
              const latest = committed();
              return latest ? Effect.succeed(latest) : refresh(draft, false);
            });
          };
          const transaction = <A, E>(
            f: (draft: ActivityBatch) => Effect.Effect<A, E>,
            validateCommit?: () => void,
            hasChanges: () => boolean = () => true,
          ) =>
            store.events.transaction(
              (draft) =>
                workflow(
                  Effect.gen(function* () {
                    const result = yield* f(draft);
                    if (!hasChanges()) return result;
                    if (draft.publications.some(hasThreshold))
                      yield* refresh(draft, true);
                    else
                      yield* draft.project(() => {
                        cached = undefined;
                      });
                    // Invalidate after the cache update, even if the caller disconnects at commit.
                    yield* db.$client.afterCommit(Effect.sync(changed));
                    return result;
                  }),
                ),
              validateCommit,
            );
          const notifyWebhookSource = (id: string) =>
            webhookSourceChanged && id.startsWith("wh_")
              ? db.$client.afterCommit(Effect.sync(webhookSourceChanged))
              : Effect.void;
          return MetricsRepository.of({
            twitchSubCounterStatus: (accountId, current) =>
              attempt(() =>
                store.events.transaction(() =>
                  TwitchSubCounter.readTwitchSubCounter(db, accountId, current),
                ),
              ),
            configureTwitchSubCounter: (input, current) =>
              attempt(() =>
                store.events.transaction(
                  () =>
                    TwitchSubCounter.configureTwitchSubCounter(
                      db,
                      input,
                      current,
                    ),
                  () => {
                    if (!current())
                      throw new RequestError(
                        "Twitch sub counter configuration changed before commit.",
                        409,
                      );
                  },
                ),
              ),
            prepareTwitchSubCounterSet: (accountId, count, current) =>
              attempt(() =>
                store.events.transaction(() =>
                  TwitchSubCounter.prepareTwitchSubCounterSet(
                    db,
                    accountId,
                    count,
                    current,
                  ),
                ),
              ),
            setTwitchSubCounter: (plan, current) =>
              attempt(() =>
                store.events.transaction(
                  () => TwitchSubCounter.setTwitchSubCounter(db, plan, current),
                  () => {
                    if (!current())
                      throw new RequestError(
                        "Twitch sub counter Set changed before commit.",
                        409,
                      );
                  },
                ),
              ),
            latestTwitchSubscriber: (accountId, current) =>
              attempt(() =>
                store.events.transaction(() =>
                  readTwitchLatestSubscriber(db, accountId, current),
                ),
              ),
            youtubeBroadcastStatus: (accountId) =>
              YoutubeBroadcasts.readStatus(db, accountId),
            youtubeBroadcastPlan: (accountId) =>
              YoutubeBroadcasts.readPlan(db, accountId),
            youtubeBroadcastChange: (change, authority) =>
              attempt(() =>
                transaction(
                  (draft) =>
                    workflow(
                      Effect.gen(function* () {
                        const result = yield* YoutubeBroadcasts.configure(
                          db,
                          change,
                          now(),
                          authority,
                        );
                        yield* draft.stageInputs(result.inputs);
                        return result.status;
                      }),
                    ),
                  () => {
                    if (!authority.isCurrent())
                      throw new AutomationInputAdmissionError(
                        "superseded",
                        "YouTube account changed before monitoring configuration commit.",
                      );
                  },
                ),
              ),
            youtubeBroadcastGap: (accountId, authority, error) =>
              attempt(() =>
                transaction(
                  (draft) =>
                    workflow(
                      Effect.gen(function* () {
                        const result = yield* YoutubeBroadcasts.gap(
                          db,
                          accountId,
                          now(),
                          authority,
                          error,
                        );
                        yield* draft.stageInputs(result.inputs);
                        const source = yield* readSource("youtube");
                        if (source?.accountId === accountId && source.enabled)
                          yield* writeSource({
                            ...source,
                            status: "degraded",
                            error:
                              error ?? "YouTube observations were interrupted",
                            updatedAt: now(),
                          });
                      }),
                    ),
                  () => {
                    if (!authority.isCurrent())
                      throw new AutomationInputAdmissionError(
                        "superseded",
                        "YouTube account changed before observation gap commit.",
                      );
                  },
                ),
              ),
            youtubeBroadcastRetire: (accountId, reason, authority) =>
              attempt(() =>
                transaction(
                  (draft) =>
                    workflow(
                      Effect.gen(function* () {
                        const result = yield* YoutubeBroadcasts.retire(
                          db,
                          accountId,
                          reason,
                          now(),
                          authority,
                        );
                        yield* draft.stageInputs(result.inputs);
                      }),
                    ),
                  () => {
                    if (!authority.isCurrent())
                      throw new AutomationInputAdmissionError(
                        "superseded",
                        "YouTube account changed before monitoring retirement commit.",
                      );
                  },
                ),
              ),
            hypeTrainStatus: (accountId) =>
              attempt(() =>
                store.events.transaction(() => hypeTrainStatus(db, accountId)),
              ),
            resetHypeTrain: (accountId, generation, isCurrent, scope) =>
              attempt(() =>
                store.events.transaction(
                  () =>
                    resetHypeTrain(db, accountId, generation, isCurrent, scope),
                  () => {
                    if (!isCurrent())
                      throw new AutomationInputAdmissionError(
                        "superseded",
                        "Twitch account changed before reset commit.",
                      );
                  },
                ),
              ),
            sources: attempt(() => readSources(db)),
            snapshot: attempt(snapshot),
            configure: (source) =>
              attempt(() =>
                transaction((draft) =>
                  Effect.gen(function* () {
                    const sources = yield* readSources(db);
                    const previous = sources.find(
                      (item) => item.id === source.id,
                    );
                    if (!previous && sources.length >= 32)
                      throw new Error("Use at most 32 sources");
                    const replaced = Boolean(
                      previous &&
                      (previous.kind !== source.kind ||
                        previous.accountId !== source.accountId ||
                        previous.resourceId !== source.resourceId ||
                        previous.url !== source.url),
                    );
                    if (source.kind === "custom" || previous?.kind === "custom")
                      yield* draft.configureChatSource(
                        source.id,
                        source,
                        replaced,
                      );
                    if (
                      previous?.kind === "youtube" &&
                      previous.id === "youtube" &&
                      (replaced || !source.enabled)
                    )
                      yield* deselectAudienceVideo(
                        db,
                        previous.accountId,
                        now(),
                      );
                    if (replaced) {
                      // Different accounts/resources must never inherit each other's totals.
                      yield* clearSource(source.id);
                    }
                    if (
                      previous?.kind === "custom" &&
                      previous.sample &&
                      source.sample
                    ) {
                      const next = new Set(
                        parseMetricSample(source.sample).map(
                          (field) => field.key,
                        ),
                      );
                      for (const field of parseMetricSample(previous.sample))
                        if (!next.has(field.key))
                          yield* db
                            .delete(metrics)
                            .where(eq(metrics.key, `${source.id}.${field.key}`))
                            .run();
                    }
                    yield* initSource(source);
                    yield* notifyWebhookSource(source.id);
                    return source;
                  }),
                ),
              ),
            remove: (id) =>
              attempt(() =>
                transaction((draft) =>
                  Effect.gen(function* () {
                    const source = yield* readSource(id);
                    if (!source || source.kind !== "custom")
                      throw new Error(
                        "Only existing custom sources can be removed",
                      );
                    yield* draft.configureChatSource(
                      source.id,
                      undefined,
                      true,
                    );
                    // Keep named variables and overlay templates so users can repair their references.
                    yield* clearSource(source.id);
                    yield* db
                      .delete(metricSources)
                      .where(eq(metricSources.id, source.id))
                      .run();
                    yield* notifyWebhookSource(id);
                  }),
                ),
              ),
            health: (id, health) =>
              attempt(() => {
                let updated = false;
                return transaction(
                  () =>
                    Effect.gen(function* () {
                      const source = yield* readSource(id);
                      if (
                        !source?.enabled ||
                        (source.status === health.status &&
                          source.error === health.error)
                      )
                        return;
                      yield* db
                        .update(metricSources)
                        .set({ json: { ...source, ...health } })
                        .where(eq(metricSources.id, id))
                        .run();
                      updated = true;
                    }),
                  undefined,
                  () => updated,
                );
              }),
            variables: (input) =>
              attempt(() =>
                transaction(() =>
                  Effect.gen(function* () {
                    const keys = yield* db
                      .select({ key: metrics.key })
                      .from(metrics);
                    const json = validateVariables(
                      input,
                      keys.map((row) => row.key),
                    );
                    yield* db
                      .insert(variables)
                      .values({ id: 1, json })
                      .onConflictDoUpdate({
                        target: variables.id,
                        set: { json },
                      });
                  }),
                ),
              ),
            ingest: (input) =>
              attempt(() =>
                workflow(
                  Effect.gen(function* () {
                    const admission = input.admission;
                    const batchAdmission =
                      input.kind === "batch" ? input.admission : undefined;
                    if (batchAdmission?.input)
                      Schema.decodeUnknownSync(AutomationInputSchema)(
                        batchAdmission.input,
                      );
                    let staged = false;
                    let proofRecorded = false;
                    const checkCurrent = () => {
                      if (batchAdmission && now() > batchAdmission.deadline)
                        throw new AutomationInputAdmissionError(
                          "expired",
                          "Viewer sample expired before admission; the next live sample will establish a new baseline",
                        );
                      if (
                        (admission && !admission.isCurrent()) ||
                        (input.kind === "event" &&
                          input.publisher?.isCurrent &&
                          !input.publisher.isCurrent())
                      )
                        throw new AutomationInputAdmissionError(
                          "superseded",
                          "Metric event owner was superseded before admission",
                        );
                    };
                    return yield* transaction(
                      (draft) =>
                        workflow(
                          Effect.gen(function* () {
                            const pollAdmission =
                              input.kind === "event" &&
                              input.admission?.kind === "youtubePoll"
                                ? input.admission.data
                                : undefined;
                            const pollDecision =
                              input.kind === "event" && pollAdmission
                                ? yield* observeYoutubePoll(
                                    db,
                                    input.event,
                                    pollAdmission,
                                    now(),
                                    checkCurrent,
                                  )
                                : undefined;
                            if (pollDecision?.duplicate)
                              return { duplicate: true, accepted: true };
                            let event: PlatformEvent | undefined;
                            let batch: MetricBatch;
                            if (input.kind === "batch") batch = input.batch;
                            else {
                              event =
                                pollDecision?.canonical?.event ?? input.event;
                              batch = {
                                id: event.id,
                                sourceId: event.sourceId,
                                observedAt: event.observedAt,
                                origin: "event",
                                updates: [],
                              };
                            }
                            const contentFingerprint =
                              admission && event
                                ? createHash("sha256")
                                    .update(
                                      JSON.stringify([
                                        event.type,
                                        event.observedAt,
                                        event.payload,
                                        ...(input.kind === "event" &&
                                        input.admission?.kind ===
                                          "twitchLatestSubscriber"
                                          ? [
                                              input.admission.data
                                                .messageTimestamp,
                                            ]
                                          : []),
                                      ]),
                                    )
                                    .digest("hex")
                                : batchAdmission
                                  ? createHash("sha256")
                                      .update(
                                        JSON.stringify({
                                          batch,
                                          input: batchAdmission.input,
                                          deadline: batchAdmission.deadline,
                                          ...(batchAdmission.youtubeBroadcast
                                            ? {
                                                youtubeBroadcast:
                                                  batchAdmission.youtubeBroadcast,
                                              }
                                            : {}),
                                        }),
                                      )
                                      .digest("hex")
                                  : null;
                            const fingerprint =
                              input.kind === "event" &&
                              input.admission?.kind === "youtubeChatMessage"
                                ? `${youtubeChatMessageReceiptPrefix}${contentFingerprint}`
                                : contentFingerprint;
                            const subscriberAdmission =
                              input.kind === "event" &&
                              input.admission?.kind === "twitchLatestSubscriber"
                                ? input.admission.data
                                : undefined;
                            let subCounterInput: AutomationInput | undefined;
                            if (subscriberAdmission) {
                              if (!event || !admission)
                                throw new AutomationInputAdmissionError(
                                  "invalid",
                                  "Twitch subscriber observation requires its captured event.",
                                );
                              validateTwitchLatestSubscriber(
                                event,
                                subscriberAdmission,
                                admission.accountId,
                              );
                            }
                            const giftAdmission =
                              input.kind === "event" &&
                              input.admission?.kind === "youtubeGift"
                                ? input.admission.data
                                : undefined;
                            const giftDecision =
                              event && giftAdmission
                                ? yield* observeYoutubeGift(
                                    db,
                                    event,
                                    giftAdmission,
                                    now(),
                                    checkCurrent,
                                  )
                                : undefined;
                            if (giftDecision?.duplicate)
                              return { duplicate: true, accepted: true };
                            let chatSourceInput: AutomationInput | undefined;
                            if (admission && !giftAdmission && !pollAdmission) {
                              const prior = yield* db
                                .select()
                                .from(metricReceipts)
                                .where(
                                  and(
                                    eq(metricReceipts.source, batch.sourceId),
                                    eq(metricReceipts.id, batch.id),
                                  ),
                                )
                                .get();
                              if (prior) {
                                if (prior.fingerprint !== fingerprint)
                                  throw new AutomationInputAdmissionError(
                                    "identity-conflict",
                                    "Retained event receipt does not match this payload",
                                  );
                                return { duplicate: true, accepted: true };
                              }
                              if (
                                input.kind === "event" &&
                                input.admission?.reconcileOnly &&
                                input.admission.kind !== "youtubeChatMessage"
                              )
                                return { duplicate: false, accepted: false };
                              if (
                                input.kind === "event" &&
                                input.admission?.kind === "youtubeChatMessage"
                              ) {
                                const selected = input.admission.data;
                                if (
                                  !event ||
                                  youtubeChatMessageContext(selected)
                                    .accountId !== input.admission.accountId
                                )
                                  throw new AutomationInputAdmissionError(
                                    "invalid",
                                    "YouTube message admission requires its captured account and raw message.",
                                  );
                                validateYoutubeChatOrigin(event, selected);
                                if (
                                  !input.admission.reconcileOnly &&
                                  selected.mode === "history" &&
                                  !selected.chat.history
                                )
                                  throw new AutomationInputAdmissionError(
                                    "invalid",
                                    "A new YouTube history origin requires an observed sender.",
                                  );
                                if (
                                  selected.mode !== "history" &&
                                  !input.admission.reconcileOnly
                                )
                                  chatSourceInput = youtubeChatMessageInput(
                                    event,
                                    selected,
                                  );
                                const chat = yield* draft.stageChat({
                                  ...selected.chat,
                                  ...(input.admission.reconcileOnly
                                    ? { reconcileOnly: true as const }
                                    : {}),
                                });
                                if (chat.status === "command-duplicate") {
                                  // Both current command and raw-message intake share this receipt.
                                  // Acknowledging the command must not execute the raw route a second time.
                                  if (input.admission.isCurrent()) {
                                    yield* checkYoutubeChatMessageReceiptCapacity(
                                      db,
                                      now(),
                                    );
                                    yield* db
                                      .insert(metricReceipts)
                                      .values({
                                        source: batch.sourceId,
                                        id: batch.id,
                                        received: Math.max(
                                          now(),
                                          batch.observedAt,
                                        ),
                                        fingerprint,
                                      })
                                      .run();
                                    proofRecorded = true;
                                  }
                                  return { duplicate: true, accepted: true };
                                }
                                if (chat.status === "unaccepted")
                                  return { duplicate: false, accepted: false };
                                yield* checkYoutubeChatMessageReceiptCapacity(
                                  db,
                                  now(),
                                );
                                if (selected.mode === "history") {
                                  checkCurrent();
                                  if (
                                    !Number.isSafeInteger(event.observedAt) ||
                                    event.observedAt < 0 ||
                                    event.observedAt > now() + 30000 ||
                                    event.observedAt < now() - 30 * 86400000
                                  )
                                    throw new AutomationInputAdmissionError(
                                      "expired",
                                      "YouTube raw origin is outside its admission window.",
                                    );
                                  yield* db
                                    .insert(metricReceipts)
                                    .values({
                                      source: batch.sourceId,
                                      id: batch.id,
                                      received: Math.max(
                                        now(),
                                        batch.observedAt,
                                      ),
                                      fingerprint,
                                    })
                                    .run();
                                  proofRecorded = true;
                                  return { duplicate: false, accepted: true };
                                }
                              }
                              checkCurrent();
                              if (batch.observedAt < now() - 30 * 86400000)
                                throw new AutomationInputAdmissionError(
                                  "expired",
                                  "Unaccepted event is outside the thirty-day admission window",
                                );
                            }
                            const broadcastAdmission =
                              batchAdmission?.youtubeBroadcast;
                            if (broadcastAdmission) {
                              const result = yield* YoutubeBroadcasts.observe(
                                db,
                                broadcastAdmission.frame,
                                now(),
                                {
                                  accountId: batchAdmission.accountId,
                                  isCurrent: batchAdmission.isCurrent,
                                },
                              );
                              if (result.duplicate)
                                throw new AutomationInputAdmissionError(
                                  "identity-conflict",
                                  "YouTube broadcast frame proof has no matching metric receipt.",
                                );
                              yield* draft.stageInputs(result.inputs);
                            }
                            if (
                              batchAdmission &&
                              (!Number.isSafeInteger(batchAdmission.deadline) ||
                                batchAdmission.deadline < batch.observedAt)
                            )
                              throw new AutomationInputAdmissionError(
                                "invalid",
                                "Invalid viewer sample deadline",
                              );
                            if (giftAdmission || pollAdmission) checkCurrent();
                            const source = yield* readSource(batch.sourceId);
                            if (!source)
                              throw new RequestError("Unknown metric source");
                            if (
                              admission &&
                              source.accountId !== admission.accountId
                            )
                              throw new AutomationInputAdmissionError(
                                "superseded",
                                "Metric source account changed before admission",
                              );
                            const target =
                              input.kind === "event" &&
                              input.admission &&
                              "target" in input.admission
                                ? input.admission.target
                                : undefined;
                            if (
                              target &&
                              (source.kind !== "youtube" ||
                                source.id !== "youtube" ||
                                (target.kind === "selected" &&
                                  source.resourceId !== target.broadcastId))
                            )
                              throw new AutomationInputAdmissionError(
                                "superseded",
                                "YouTube broadcast source changed before support admission.",
                              );
                            if (
                              batchAdmission &&
                              (!source.enabled ||
                                !(broadcastAdmission
                                  ? source.kind === "youtube"
                                  : ["kick", "twitch"].includes(source.kind)) ||
                                source.id !== source.kind ||
                                (!broadcastAdmission &&
                                  (source.transport !== "poll" ||
                                    !source.capabilities.includes("viewers"))))
                            )
                              throw new AutomationInputAdmissionError(
                                "superseded",
                                "Managed viewer source changed before admission",
                              );
                            if (
                              input.kind === "batch" &&
                              batch.origin !== "manual" &&
                              !source.enabled
                            )
                              throw new RequestError(
                                "Enable the source before forwarding metrics",
                                409,
                              );
                            if (
                              broadcastAdmission &&
                              source.resourceId !==
                                broadcastAdmission.selectedId
                            )
                              batch = {
                                ...batch,
                                updates: batch.updates.filter(
                                  (update) =>
                                    ![
                                      "youtube.title",
                                      "youtube.viewers",
                                      "youtube.is_live",
                                      "youtube.video_views",
                                      "youtube.likes",
                                      "youtube.comments",
                                    ].includes(update.key),
                                ),
                              };
                            const subscriberObservationOnly =
                              !!subscriberAdmission && !source.enabled;
                            if (
                              event &&
                              ((!source.enabled &&
                                !subscriberObservationOnly) ||
                                event.test)
                            )
                              throw new RequestError(
                                "Enable the source and use a live event before forwarding events",
                              );
                            if (giftDecision && !giftDecision.canonical) {
                              if (giftDecision.sourceInput)
                                yield* draft.stageInputs([
                                  giftDecision.sourceInput,
                                ]);
                              staged = true;
                              return { duplicate: false, accepted: true };
                            }
                            if (pollDecision && !pollDecision.canonical) {
                              if (pollDecision.sourceInput)
                                yield* draft.stageInputs([
                                  pollDecision.sourceInput,
                                ]);
                              staged = true;
                              return { duplicate: false, accepted: true };
                            }
                            const bridgeDefinition =
                              source.kind === "custom" && event
                                ? source.eventDefinitions?.find(
                                    (d) => d.type === event.type,
                                  )
                                : undefined;
                            const displayOnly =
                              bridgeDefinition?.intake === "chat";
                            if (
                              !batch.id ||
                              batch.id.length >
                                (pollAdmission
                                  ? youtubeModerationIdentityByteLimit + 7
                                  : subscriberAdmission || target
                                    ? youtubeModerationIdentityByteLimit
                                    : 200) ||
                              !Number.isSafeInteger(batch.observedAt) ||
                              batch.observedAt < 0 ||
                              batch.observedAt > now() + 30000 ||
                              (!displayOnly &&
                                batch.observedAt < now() - 30 * 86400000) ||
                              batch.updates.length > 200
                            )
                              throw new Error(
                                "Invalid metric batch ID, timestamp, or size",
                              );
                            const messageProof = sql`${metricReceipts.fingerprint} GLOB 'bridge-message:*'`;
                            const noticeProof = sql`${metricReceipts.fingerprint} GLOB 'bridge-notice:*'`;
                            const messageCutoff =
                              now() - webhookReplayWindow.display;
                            if (source.kind === "custom")
                              yield* db
                                .delete(metricReceipts)
                                .where(
                                  and(
                                    messageProof,
                                    lt(metricReceipts.received, messageCutoff),
                                  ),
                                );
                            const receipt = yield* db
                              .select({
                                fingerprint: metricReceipts.fingerprint,
                              })
                              .from(metricReceipts)
                              .where(
                                and(
                                  eq(metricReceipts.source, source.id),
                                  eq(metricReceipts.id, batch.id),
                                ),
                              )
                              .get();
                            // A saved proof owns its class even if the event definition changes.
                            const previousClass = receipt?.fingerprint?.split(
                              ":",
                              1,
                            )[0];
                            const previousBridge =
                              previousClass === "bridge" ||
                              previousClass === "bridge-message" ||
                              previousClass === "bridge-notice";
                            const bridgeClass = previousBridge
                              ? previousClass
                              : displayOnly
                                ? "bridge-message"
                                : bridgeDefinition?.chatDisplay
                                  ? "bridge-notice"
                                  : undefined;
                            const bridgeFingerprint =
                              event && bridgeClass
                                ? bridgeClass + ":" + webhookFingerprint(event)
                                : undefined;
                            if (receipt) {
                              if (
                                previousBridge &&
                                receipt.fingerprint !== bridgeFingerprint
                              )
                                throw new AutomationInputAdmissionError(
                                  "identity-conflict",
                                  "Bridge event ID was already used for different content",
                                );
                              return { duplicate: true };
                            }
                            if (bridgeFingerprint && event) {
                              if (
                                displayOnly &&
                                event.observedAt < messageCutoff
                              )
                                throw new AutomationInputAdmissionError(
                                  "expired",
                                  "Chat message is outside the one-hour delivery window",
                                );
                              if (JSON.stringify(event.payload).length > 64000)
                                throw new Error("Event payload exceeds 64 KB");
                              const active = yield* db
                                .select({ count: count() })
                                .from(metricReceipts)
                                .where(
                                  and(
                                    eq(metricReceipts.source, source.id),
                                    displayOnly ? messageProof : noticeProof,
                                    sql`${metricReceipts.received} >= ${displayOnly ? messageCutoff : now() - 30 * 86400000}`,
                                  ),
                                )
                                .get();
                              if ((active?.count ?? 0) >= 100000)
                                throw new AutomationInputAdmissionError(
                                  "capacity",
                                  displayOnly
                                    ? "Chat message receipt capacity reached; retry after messages expire"
                                    : "Chat notice receipt capacity reached; retry after notices expire",
                                );
                            }
                            if (subscriberAdmission) {
                              if (
                                !event ||
                                !admission ||
                                source.kind !== "twitch" ||
                                source.id !== "twitch"
                              )
                                throw new AutomationInputAdmissionError(
                                  "invalid",
                                  "Twitch subscriber observation requires its primary Twitch source.",
                                );
                              yield* observeTwitchLatestSubscriber(
                                db,
                                event,
                                subscriberAdmission,
                                admission.accountId,
                                () => {
                                  checkCurrent();
                                  return true;
                                },
                              );
                              subCounterInput =
                                yield* TwitchSubCounter.observeTwitchSubCounter(
                                  db,
                                  admission.accountId,
                                  subscriberAdmission.messageId,
                                  event.observedAt,
                                  subscriberAdmission.profile,
                                  () => {
                                    checkCurrent();
                                    return true;
                                  },
                                );
                            }
                            const custom =
                              event && source.kind === "custom"
                                ? normalizeCustomActivity(
                                    source,
                                    event.type,
                                    event.payload,
                                  )
                                : undefined;
                            let activity: Activity | undefined;
                            try {
                              const capture =
                                input.kind === "event"
                                  ? input.admission
                                  : undefined;
                              if (subscriberObservationOnly)
                                activity = undefined;
                              else if (pollAdmission)
                                activity = pollDecision?.canonical?.activity;
                              else if (capture && capture.kind !== "metadata") {
                                // An admitted event may intentionally have no public activity.
                                activity =
                                  "activity" in capture
                                    ? capture.activity
                                    : undefined;
                              } else if (event)
                                activity = normalizeEvent(
                                  event,
                                  source.kind,
                                  source,
                                  custom,
                                );
                            } catch (error) {
                              if (
                                input.kind === "event" &&
                                input.admission?.kind === "metadata"
                              )
                                throw new AutomationInputAdmissionError(
                                  "invalid",
                                  "Kick channel metadata has invalid or unsupported public fields",
                                );
                              throw error;
                            }
                            if (
                              input.kind === "event" &&
                              input.admission?.kind === "nativeFollow"
                            ) {
                              if (
                                source.kind !== "kick" ||
                                event?.type !== "channel.followed" ||
                                !activity
                              )
                                throw new AutomationInputAdmissionError(
                                  "invalid",
                                  "Native follow admission requires a captured Kick follow notification.",
                                );
                              activity = yield* observeKickFollow(
                                db,
                                activity,
                                input.admission.accountId,
                                followEpoch,
                              );
                            }
                            if (
                              input.kind === "event" &&
                              input.admission?.kind === "metadata"
                            ) {
                              if (
                                source.kind !== "kick" ||
                                event?.type !== "livestream.metadata.updated" ||
                                !activity ||
                                activity.channelId !== input.admission.accountId
                              )
                                throw new AutomationInputAdmissionError(
                                  "invalid",
                                  "Metadata admission requires the selected Kick broadcaster",
                                );
                              const row = yield* db
                                .select({ value: metricSources.kickMetadata })
                                .from(metricSources)
                                .where(eq(metricSources.id, source.id))
                                .get();
                              const previous = row?.value
                                ? Schema.decodeUnknownSync(
                                    KickMetadataStateSchema,
                                  )(row.value)
                                : null;
                              const projection = enrichKickMetadata(
                                activity,
                                previous,
                                {
                                  accountId: input.admission.accountId,
                                  continuity: input.admission.data.continuity,
                                  eventId: input.event.id,
                                  observedAt: input.event.observedAt,
                                },
                              );
                              activity = projection.activity;
                              if (projection.next)
                                yield* db
                                  .update(metricSources)
                                  .set({ kickMetadata: projection.next })
                                  .where(eq(metricSources.id, source.id))
                                  .run();
                            }

                            if (
                              input.kind === "event" &&
                              input.admission?.kind === "nativePowerUp"
                            ) {
                              const redemptionId =
                                activity?.fields?.redemptionId;
                              if (
                                source.kind !== "twitch" ||
                                activity?.type !== "power_up" ||
                                activity.channelId !==
                                  input.admission.accountId ||
                                activity.actor?.provider !== "twitch" ||
                                !activity.rewardId ||
                                typeof redemptionId !== "string" ||
                                !redemptionId ||
                                input.event.type !==
                                  "channel.custom_power_up_redemption.add"
                              )
                                throw new AutomationInputAdmissionError(
                                  "invalid",
                                  "Custom power-up counters require a captured Twitch redemption.",
                                );
                              const values = yield* observeRewardRedemption(
                                db,
                                input.admission.accountId,
                                activity.rewardId,
                                activity.actor.userId,
                                { provider: "twitch-power-up", redemptionId },
                              );
                              if (!values)
                                return { duplicate: true, accepted: true };
                              activity = {
                                ...activity,
                                fields: { ...activity.fields, ...values },
                              };
                            }

                            if (
                              input.kind === "event" &&
                              input.admission?.kind === "nativeReward"
                            ) {
                              if (
                                (source.kind !== "twitch" &&
                                  source.kind !== "kick") ||
                                !activity ||
                                activity.type !== "reward" ||
                                activity.channelId !==
                                  input.admission.accountId ||
                                activity.actor?.provider !== source.kind ||
                                !activity.rewardId ||
                                (source.kind === "kick" &&
                                  !activity.resourceId) ||
                                !(
                                  source.kind === "twitch"
                                    ? [
                                        "channel.channel_points_custom_reward_redemption.add",
                                        "channel.channel_points_custom_reward_redemption.update",
                                      ]
                                    : ["channel.reward.redemption.updated"]
                                ).includes(input.event.type)
                              )
                                throw new AutomationInputAdmissionError(
                                  "invalid",
                                  "Native reward counter admission requires a captured custom redemption.",
                                );
                              if (
                                input.event.type ===
                                  "channel.channel_points_custom_reward_redemption.add" ||
                                source.kind === "kick"
                              ) {
                                const values = yield* observeRewardRedemption(
                                  db,
                                  input.admission.accountId,
                                  activity.rewardId,
                                  activity.actor.userId,
                                  source.kind === "kick"
                                    ? {
                                        provider: "kick",
                                        redemptionId: activity.resourceId!,
                                      }
                                    : { provider: "twitch" },
                                );
                                activity = {
                                  ...activity,
                                  fields: { ...activity.fields, ...values },
                                };
                              }
                            }
                            if (
                              input.kind === "event" &&
                              activity &&
                              input.admission?.kind === "channelMetadata"
                            ) {
                              activity = yield* observeTwitchChannelMetadata(
                                db,
                                activity,
                                input.admission.accountId,
                                input.admission.data.epoch,
                              );
                            }
                            if (
                              input.kind === "event" &&
                              input.admission?.kind === "hypeTrain"
                            ) {
                              if (
                                !activity ||
                                ![
                                  "hype_train_begin",
                                  "hype_train_progress",
                                  "hype_train_end",
                                ].includes(activity.type)
                              )
                                throw new AutomationInputAdmissionError(
                                  "invalid",
                                  "Captured Hype Train admission requires a strict train event.",
                                );
                              activity = yield* observeHypeTrain(
                                db,
                                activity,
                                input.admission.accountId,
                                input.admission.data.generation,
                              );
                            }
                            const supportInput =
                              input.kind === "event" &&
                              input.admission?.kind === "youtubeSupport"
                                ? (() => {
                                    if (
                                      source.kind !== "youtube" ||
                                      !activity ||
                                      !event ||
                                      input.admission.data.fields.account_id !==
                                        input.admission.accountId
                                    )
                                      throw new AutomationInputAdmissionError(
                                        "invalid",
                                        "YouTube support admission requires the captured account and canonical event.",
                                      );
                                    return youtubeSupportInput(
                                      event,
                                      activity,
                                      input.admission.data,
                                    );
                                  })()
                                : undefined;
                            const membershipInput =
                              input.kind === "event" &&
                              input.admission?.kind === "youtubeMembership"
                                ? (() => {
                                    if (
                                      source.kind !== "youtube" ||
                                      !event ||
                                      input.admission.data.projection.fields
                                        .account_id !==
                                        input.admission.accountId
                                    )
                                      throw new AutomationInputAdmissionError(
                                        "invalid",
                                        "YouTube membership admission requires its captured account and selected event.",
                                      );
                                    return youtubeMembershipInput(
                                      event,
                                      activity,
                                      input.admission.data,
                                    );
                                  })()
                                : undefined;
                            const modeInput =
                              input.kind === "event" &&
                              input.admission?.kind === "youtubeMode"
                                ? (() => {
                                    if (
                                      !event ||
                                      input.admission.data.projection.fields
                                        .account_id !==
                                        input.admission.accountId
                                    )
                                      throw new AutomationInputAdmissionError(
                                        "invalid",
                                        "YouTube sponsor-only admission requires its captured account and selected notification.",
                                      );
                                    return youtubeModeInput(
                                      event,
                                      input.admission.data,
                                    );
                                  })()
                                : undefined;
                            const moderationInput =
                              input.kind === "event" &&
                              input.admission?.kind === "youtubeModeration"
                                ? (() => {
                                    if (
                                      !event ||
                                      input.admission.data.projection.fields
                                        .account_id !==
                                        input.admission.accountId
                                    )
                                      throw new AutomationInputAdmissionError(
                                        "invalid",
                                        "YouTube moderation admission requires its captured account and selected notification.",
                                      );
                                    return youtubeModerationInput(
                                      event,
                                      input.admission.data,
                                    );
                                  })()
                                : undefined;
                            if (
                              activity &&
                              admission &&
                              source.kind === "twitch" &&
                              source.id === "twitch"
                            ) {
                              yield* observeTwitchParticipation(
                                db,
                                admission.accountId,
                                activity,
                                now(),
                              );
                            }
                            if (
                              event &&
                              !subscriberObservationOnly &&
                              !displayOnly
                            )
                              batch = eventBatch(
                                event,
                                custom,
                                input.kind === "event" &&
                                  input.admission?.kind === "youtubeChatMessage"
                                  ? "counter"
                                  : "fields",
                              );
                            if (activity && !displayOnly)
                              batch = {
                                ...batch,
                                updates: [
                                  ...batch.updates,
                                  ...activityMetrics(activity),
                                ],
                              };
                            if (batch.updates.length > 200)
                              throw new Error("Event has too many fields");
                            const keys = new Set<string>();
                            for (const update of batch.updates) {
                              if (
                                !metricKeyPattern.test(update.key) ||
                                update.key.length > 200 ||
                                !update.key.startsWith(`${source.id}.`) ||
                                keys.has(update.key)
                              )
                                throw new Error(
                                  "Metric keys must be unique and belong to their source namespace",
                                );
                              keys.add(update.key);
                            }
                            if (
                              source.kind === "custom" &&
                              source.sample &&
                              !event
                            ) {
                              const declared = new Set(
                                parseMetricSample(source.sample).map(
                                  (field) => `${source.id}.${field.key}`,
                                ),
                              );
                              // Ignore old or undeclared response fields instead of reviving removed metrics.
                              batch = {
                                ...batch,
                                updates: batch.updates.filter((update) =>
                                  declared.has(update.key),
                                ),
                              };
                            }
                            const existing = yield* readingsForWrite(
                              batch.updates.map((update) => update.key),
                            );
                            for (const update of batch.updates) {
                              const previous = existing.get(update.key);
                              const value = update.value;
                              if (
                                (typeof value === "number" &&
                                  !Number.isFinite(value)) ||
                                (typeof value === "string" &&
                                  value.length > 2000) ||
                                (update.unit?.length ?? 0) > 40
                              )
                                throw new RequestError("Invalid metric value");
                              if (
                                previous &&
                                value !== null &&
                                typeof value !== previous.type
                              )
                                throw new RequestError(
                                  "Metric type cannot change",
                                );
                              if (
                                update.operation === "increment" &&
                                (typeof value !== "number" ||
                                  value < 0 ||
                                  (previous &&
                                    previous.semantics !== "counter"))
                              )
                                throw new Error(
                                  "Only nonnegative event counters may be incremented",
                                );
                              if (
                                previous &&
                                batch.observedAt < previous.observedAt &&
                                update.operation !== "increment"
                              )
                                continue;
                              if (
                                source.enabled &&
                                source.kind !== "custom" &&
                                source.id === source.kind &&
                                update.key === source.id + ".is_live" &&
                                typeof value === "boolean" &&
                                batch.origin !== "manual"
                              ) {
                                const streamId =
                                  source.kind === "youtube"
                                    ? source.resourceId
                                    : batch.audienceStreamId;
                                if (!value || streamId) {
                                  yield* observeAudienceStream(db, {
                                    platform: source.kind,
                                    accountId: source.accountId,
                                    streamId: value ? streamId! : null,
                                    observedAt: batch.observedAt,
                                  });
                                }
                              }
                              const semantics =
                                update.operation === "increment"
                                  ? "counter"
                                  : (previous?.semantics ?? "gauge");
                              const next =
                                update.operation === "increment"
                                  ? Number(previous?.value ?? 0) + Number(value)
                                  : value;
                              if (
                                typeof next === "number" &&
                                !Number.isFinite(next)
                              )
                                throw new Error("Counter overflow");
                              const definition: MetricDefinition = previous ?? {
                                key: update.key,
                                label: update.key,
                                type:
                                  value === null
                                    ? "number"
                                    : (typeof value as MetricDefinition["type"]),
                                semantics,
                                unit: update.unit ?? "",
                              };
                              yield* writeMetric({
                                ...definition,
                                key: update.key,
                                sourceId: source.id,
                                value: next,
                                observedAt: Math.max(
                                  previous?.observedAt ?? 0,
                                  batch.observedAt,
                                ),
                                receivedAt: now(),
                                staleAfterMs: metricFreshness(
                                  source,
                                  update.key,
                                ),
                                status: next === null ? "unavailable" : "fresh",
                                origin: batch.origin,
                              });
                            }
                            yield* db
                              .delete(metricReceipts)
                              .where(
                                lt(
                                  metricReceipts.received,
                                  now() - 30 * 86400000,
                                ),
                              )
                              .run();
                            yield* db
                              .insert(metricReceipts)
                              .values({
                                source: source.id,
                                id: batch.id,
                                received: Math.max(now(), batch.observedAt),
                                fingerprint: bridgeFingerprint ?? fingerprint,
                              })
                              .run();
                            if (event) {
                              const publisher =
                                input.kind === "event"
                                  ? input.publisher
                                  : undefined;
                              if (publisher?.kind === "custom-webhook")
                                yield* appendDeveloperWebhookEvent(
                                  db,
                                  event,
                                  publisher,
                                  bridgeDefinition,
                                  custom,
                                );
                              else if (publisher)
                                yield* appendDeveloperSupporterEvent(
                                  db,
                                  event,
                                  publisher,
                                );
                              const record = {
                                source: source.id,
                                id: batch.id,
                                type: event.type,
                                json: event.payload,
                                received: now(),
                              };
                              if (source.kind === "custom")
                                yield* db
                                  .insert(latestCustomEvents)
                                  .values(record)
                                  .onConflictDoUpdate({
                                    target: latestCustomEvents.source,
                                    set: record,
                                  });
                              yield* db
                                .insert(metricEvents)
                                .values(record)
                                .onConflictDoUpdate({
                                  target: [
                                    metricEvents.source,
                                    metricEvents.id,
                                  ],
                                  set: record,
                                });
                              // Retain the latest payloads; receipt IDs outlive this inspection window.
                              const rowid = sql<number>`rowid`;
                              yield* db
                                .delete(metricEvents)
                                .where(
                                  notInArray(
                                    rowid,
                                    db
                                      .select({
                                        rowid,
                                      })
                                      .from(metricEvents)
                                      .orderBy(desc(metricEvents.received))
                                      .limit(1000),
                                  ),
                                )
                                .run();
                            }
                            if (batchAdmission?.input)
                              yield* draft.stageInputs([batchAdmission.input]);
                            if (subCounterInput)
                              yield* draft.stageInputs([subCounterInput]);
                            if (giftDecision?.sourceInput)
                              yield* draft.stageInputs([
                                giftDecision.sourceInput,
                              ]);
                            if (supportInput)
                              yield* draft.stageInputs([supportInput]);
                            if (membershipInput)
                              yield* draft.stageInputs([membershipInput]);
                            if (modeInput)
                              yield* draft.stageInputs([modeInput]);
                            if (moderationInput)
                              yield* draft.stageInputs([moderationInput]);
                            if (chatSourceInput)
                              yield* draft.stageInputs([chatSourceInput]);
                            if (pollDecision?.sourceInput)
                              yield* draft.stageInputs([
                                pollDecision.sourceInput,
                              ]);
                            if (
                              activity &&
                              input.kind === "event" &&
                              source.kind === "kick" &&
                              input.admission &&
                              activity.channelId ===
                                input.admission.accountId &&
                              activity.actor?.provider === "kick"
                            )
                              activity = yield* enrichKickActivity(
                                db,
                                activity,
                              );
                            if (activity) {
                              if (source.kind === "custom") {
                                // Receipts identify producer retries. Activity identifies each accepted occurrence,
                                // even when a recreated source starts numbering its events from one again.
                                const order = yield* db.get<{
                                  sequence: number;
                                }>(
                                  sql`INSERT INTO custom_event_sequence(slot,sequence) VALUES(1,1)
                                      ON CONFLICT(slot) DO UPDATE SET sequence=sequence+1 RETURNING sequence`,
                                );
                                if (!order)
                                  return yield* Effect.die(
                                    new Error(
                                      "Custom event sequence upsert returned no row",
                                    ),
                                  );
                                activity = {
                                  ...activity,
                                  arrivalSequence: order.sequence,
                                  id: JSON.stringify([
                                    source.id,
                                    batch.id,
                                    order.sequence,
                                  ]),
                                };
                              }
                              if (
                                source.kind === "youtube" &&
                                input.kind === "event" &&
                                input.admission
                              )
                                activity = {
                                  ...activity,
                                  youtubeAccountId: input.admission.accountId,
                                };
                              if (displayOnly)
                                yield* draft.appendMessage(activity);
                              else yield* draft.append(activity);
                            }
                            if (broadcastAdmission)
                              yield* writeSource({
                                ...source,
                                status: broadcastAdmission.metricError
                                  ? "degraded"
                                  : "connected",
                                error: broadcastAdmission.metricError ?? null,
                                updatedAt: now(),
                              });
                            else if (
                              !admission &&
                              source.transport === "push" &&
                              batch.origin !== "manual" &&
                              (source.status !== "connected" ||
                                source.error !== null)
                            )
                              yield* writeSource({
                                ...source,
                                status: "connected",
                                error: null,
                                updatedAt: now(),
                              });
                            staged = true;
                            return {
                              duplicate: false,
                              ...(admission ? { accepted: true } : {}),
                            };
                          }),
                        ),
                      () => {
                        if (staged || proofRecorded) checkCurrent();
                      },
                      () => staged,
                    );
                  }),
                ),
              ),
          });
        }),
      ),
    ),
  );
}
