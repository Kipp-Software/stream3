import { awaitActivation } from "../activation.ts";
import type { MetricPublisher } from "../developer/webhook-events.ts";
import { randomUUID } from "node:crypto";
import * as Queue from "effect/Queue";
import { appendMissingWebhookDefinitionFields } from "./webhook-fields.ts";
import {
  pollingEvent,
  resetViewerContinuity,
  viewerSample,
  type PollingControl,
} from "./polling.ts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schedule from "effect/Schedule";
import * as Duration from "effect/Duration";
import * as Fiber from "effect/Fiber";
import * as Semaphore from "effect/Semaphore";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import {
  validateSource,
  type ApiInput,
  type MetricsSnapshot,
  type SourceConfig,
  type PlatformEvent,
  type AccountProvider,
  isYoutubeBroadcastEvent,
  isYoutubeMembershipEvent,
  isYoutubePollEvent,
  isYoutubeModeEvent,
  isYoutubeModerationEvent,
  isYoutubeChatMessageEvent,
  isYoutubePresenceEvent,
  isYoutubeNewSubscriberEvent,
} from "@stream3/contracts";
import { MetricsRepository, type MetricEventAdmission } from "./repository.ts";

import { AdapterRegistry, type Credentials } from "./adapters.ts";
import { MetricsError, SourceError } from "./errors.ts";
import { isYoutubeModeType } from "@stream3/providers/youtube-mode-events";
import { isYoutubeModerationType } from "@stream3/providers/youtube-moderation-events";
import { isYoutubeChatMessageType } from "@stream3/providers/youtube-chat-message-events";
const CredentialsSchema = Schema.Struct({
  accessToken: Schema.String,
  clientId: Schema.optional(Schema.String),
});
export class Metrics extends Context.Service<
  Metrics,
  {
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
    readonly connection: (
      provider: AccountProvider,
      healthy: boolean,
    ) => Effect.Effect<void>;
    readonly snapshot: Effect.Effect<MetricsSnapshot>;
    readonly configure: (
      input: unknown,
      credentials?: unknown,
    ) => Effect.Effect<SourceConfig, MetricsError>;
    readonly configureWebhookSource: (
      defaults: SourceConfig,
      restoreMissingEventDefinitions?: boolean,
      restoreMissingEventFields?: boolean,
    ) => Effect.Effect<SourceConfig, MetricsError>;
    readonly remove: (id: string) => Effect.Effect<void, MetricsError>;
    readonly ingest: (
      batch: ApiInput<"/api/metrics/ingest">,
    ) => Effect.Effect<{ duplicate: boolean }, MetricsError>;
    readonly event: (
      event: PlatformEvent,
      publisher?: MetricPublisher,
    ) => Effect.Effect<{ duplicate: boolean; test?: boolean }, MetricsError>;
    readonly guardedMetadata: (
      event: PlatformEvent,
      admission: {
        accountId: string;
        isCurrent: () => boolean;
        reconcileOnly?: boolean;
      },
    ) => Effect.Effect<boolean, MetricsError>;
    readonly guardedEvent: (
      event: PlatformEvent,
      admission: MetricEventAdmission,
    ) => Effect.Effect<boolean, MetricsError>;
    readonly variables: (input: unknown) => Effect.Effect<void, MetricsError>;
  }
>()("stream3/Metrics") {}
export const metricsLayer = Layer.effect(
  Metrics,
  Effect.gen(function* () {
    const repository = yield* MetricsRepository;
    const registry = yield* AdapterRegistry;
    const scope = yield* Effect.scope;
    const lock = yield* Semaphore.make(1);
    const generations = new Map<string, symbol>();
    // A queued push belongs to the configuration it arrived under.
    const admitPush = <A>(
      id: string,
      write: Effect.Effect<A, MetricsError>,
    ) => {
      const generation = generations.get(id);
      return lock.withPermit(
        Effect.suspend(() =>
          generations.get(id) === generation
            ? write
            : Effect.fail(
                new MetricsError({
                  message: "Metric source changed before admission",
                }),
              ),
        ),
      );
    };
    const workers = new Map<string, Fiber.Fiber<void, never>>();
    const vault = new Map<string, Credentials>();
    type ManagedControl = PollingControl & { source: SourceConfig };
    const controls = new Map<string, ManagedControl>();
    const connections = new Map<AccountProvider, boolean>();
    let metadataContinuity = randomUUID();
    let cached: MetricsSnapshot = {
      sources: [],
      metrics: {},
      definitions: [],
      variables: {},
    };
    const snapshot = repository.snapshot.pipe(
      Effect.tap((value) =>
        Effect.sync(() => {
          cached = value;
        }),
      ),
      Effect.catchTag("MetricsError", () =>
        Effect.sync(() => ({
          ...cached,
          sources: cached.sources.map((source) => ({
            ...source,
            status: "degraded" as const,
            error: "Metric storage is unavailable",
          })),
          metrics: Object.fromEntries(
            Object.entries(cached.metrics).map(([key, reading]) => [
              key,
              {
                ...reading,
                status:
                  reading.value === null
                    ? ("unavailable" as const)
                    : ("stale" as const),
              },
            ]),
          ),
          variables: Object.fromEntries(
            Object.entries(cached.variables).map(([key, value]) => [
              key,
              {
                ...value,
                status:
                  value.value === null
                    ? ("unavailable" as const)
                    : ("stale" as const),
              },
            ]),
          ),
        })),
      ),
    );
    const safeHealth = (
      source: SourceConfig,
      status: MetricsSnapshot["sources"][number]["status"],
      error: string | null,
    ) =>
      repository
        .health(source.id, { status, error, updatedAt: Date.now() })
        .pipe(
          Effect.catchTag("MetricsError", (error) => Effect.logError(error)),
        );
    const credentialFor = (source: SourceConfig): Credentials =>
      vault.get(source.id) ?? {
        accessToken: Redacted.make(
          process.env[`STREAM3_${source.id.toUpperCase()}_ACCESS_TOKEN`] ?? "",
        ),
        clientId:
          process.env[`STREAM3_${source.id.toUpperCase()}_CLIENT_ID`] ?? "",
      };
    const start = (source: SourceConfig) =>
      Effect.gen(function* () {
        if (!source.enabled || source.transport === "push") return;
        const managed =
          source.id === source.kind &&
          (source.kind === "twitch" || source.kind === "kick");
        const control: ManagedControl | undefined = managed
          ? {
              source,
              state: "unknown",
              healthy: connections.get(source.kind as AccountProvider) ?? false,
              revision: 0,
              observedAt: 0,
              totalsDirty: false,
              totalsRevision: 0,
              wake: yield* Queue.sliding<void>(1),
              ...(source.capabilities.includes("viewers")
                ? {
                    viewers: {
                      continuity: 0,
                      baseline: { type: "unobserved" as const },
                    },
                  }
                : {}),
            }
          : undefined;
        if (control) controls.set(source.id, control);
        const worker = Effect.gen(function* () {
          yield* safeHealth(source, "connecting", null);
          const adapter = yield* registry.get(source.kind);
          yield* adapter.messages(source, credentialFor(source), control).pipe(
            Stream.runForEach((message) =>
              Effect.gen(function* () {
                for (const batch of message.batches) {
                  const observed = message.viewerObservation;
                  if (!control?.viewers || observed?.batchId !== batch.id) {
                    yield* repository.ingest({ kind: "batch", batch });
                    continue;
                  }
                  const sample = viewerSample(
                    source,
                    batch,
                    control.viewers.baseline,
                  );
                  const isCurrent = () =>
                    controls.get(source.id) === control &&
                    control.revision === observed.requestRevision &&
                    control.viewers?.continuity === observed.continuity;
                  const admission = {
                    accountId: source.accountId,
                    isCurrent,
                    input: sample.input,
                    deadline: sample.deadline,
                  };
                  const result = yield* repository
                    .ingest({ kind: "batch", batch, admission })
                    .pipe(
                      Effect.tapError((error) =>
                        error.retryable
                          ? safeHealth(
                              source,
                              "degraded",
                              "Viewer sample is waiting for storage; polling is paused until admission or expiry",
                            )
                          : Effect.void,
                      ),
                      Effect.retry({
                        while: (error) =>
                          error.retryable === true &&
                          isCurrent() &&
                          Date.now() <= sample.deadline,
                        schedule: Schedule.exponential("1 second").pipe(
                          Schedule.modifyDelay(({ duration }) =>
                            Effect.succeed(
                              Math.min(
                                Duration.toMillis(duration),
                                30000,
                                Math.max(1, sample.deadline - Date.now()),
                              ),
                            ),
                          ),
                        ),
                      }),
                      Effect.map(() => true),
                      Effect.catchTag("MetricsError", (error) => {
                        const expired =
                          error.admissionReason === "expired" ||
                          (error.retryable === true &&
                            Date.now() > sample.deadline);
                        const superseded =
                          error.admissionReason === "superseded" ||
                          (error.retryable === true && !isCurrent());
                        if (!expired && !superseded) return Effect.fail(error);
                        return Effect.gen(function* () {
                          if (
                            controls.get(source.id) === control &&
                            control.viewers?.continuity ===
                              observed.continuity &&
                            expired
                          )
                            resetViewerContinuity(control);
                          yield* safeHealth(
                            source,
                            "degraded",
                            expired
                              ? "Viewer sample expired before admission; the next live sample establishes a new baseline"
                              : error.message,
                          );
                          return false;
                        });
                      }),
                    );
                  if (result && isCurrent())
                    control.viewers.baseline = sample.baseline;
                  if (!result) return;
                }
                const error = message.errors[0];
                yield* safeHealth(
                  source,
                  error
                    ? message.batches.length
                      ? "degraded"
                      : error.reason === "auth" || error.reason === "permission"
                        ? "auth-required"
                        : "degraded"
                    : "connected",
                  error?.message ?? null,
                );
              }).pipe(
                Effect.catchTag("MetricsError", (error) =>
                  source.kind === "custom" && !error.persistence
                    ? safeHealth(source, "degraded", error.message)
                    : Effect.fail(error),
                ),
              ),
            ),
          );
          yield* safeHealth(
            source,
            "disconnected",
            "Source stream ended; reconnect this source",
          );
        }).pipe(
          Effect.tapError((error) =>
            safeHealth(
              source,
              error instanceof SourceError &&
                (error.reason === "auth" || error.reason === "permission")
                ? "auth-required"
                : "degraded",
              error.message,
            ),
          ),
          Effect.retry({
            while: (error) =>
              error instanceof MetricsError
                ? error.persistence === true
                : error.reason === "network" || error.reason === "rate-limit",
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
          // The error tap already published health for the final failed attempt.
          Effect.ignore,
          Effect.catchDefect(() =>
            safeHealth(
              source,
              "degraded",
              "Source adapter failed unexpectedly; reconnect this source",
            ),
          ),
          Effect.ensuring(
            Effect.sync(() => {
              if (controls.get(source.id) === control)
                controls.delete(source.id);
            }),
          ),
          Effect.withSpan("metrics.source", {
            attributes: { "source.id": source.id, "source.kind": source.kind },
          }),
        );
        workers.set(
          source.id,
          yield* Effect.forkIn(
            Effect.interruptible(Effect.andThen(awaitActivation, worker)),
            scope,
          ),
        );
      });
    for (const source of yield* repository.sources) {
      // Connected account sources start after Accounts validates restored credentials.
      if (source.id === source.kind && source.kind !== "custom") continue;
      yield* start(source);
    }
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        vault.clear();
        workers.clear();
        controls.clear();
        connections.clear();
      }),
    );
    const attempt = <A>(f: () => A) =>
      Effect.try({
        try: f,
        catch: (error) =>
          new MetricsError({
            message:
              error instanceof Error ? error.message : "Invalid metrics input",
          }),
      });
    // Caller holds the metrics owner lock through persistence and worker transitions.
    const saveSource = (
      source: SourceConfig,
      previous: SourceConfig | undefined,
      secret?: { accessToken: string; clientId?: string },
    ) =>
      Effect.gen(function* () {
        if (source.id === "kick") metadataContinuity = randomUUID();
        const worker = workers.get(source.id);
        if (worker) {
          const previousControl = controls.get(source.id);
          if (previousControl) {
            previousControl.revision++;
            resetViewerContinuity(previousControl);
          }
          yield* Fiber.interrupt(worker);
          workers.delete(source.id);
        }
        // Disconnecting a managed account retires its authority even if storage fails.
        const retired =
          !source.enabled &&
          previous &&
          previous.kind !== "custom" &&
          previous.id === previous.kind;
        if (retired) vault.delete(source.id);
        const saved = yield* repository
          .configure(source)
          .pipe(
            Effect.onError(() =>
              worker && previous && !retired ? start(previous) : Effect.void,
            ),
          );
        generations.set(source.id, Symbol());
        if (
          !source.enabled ||
          (previous &&
            (previous.accountId !== source.accountId ||
              previous.kind !== source.kind))
        )
          vault.delete(source.id);
        if (secret && source.enabled)
          vault.set(source.id, {
            ...secret,
            accessToken: Redacted.make(secret.accessToken),
          });
        yield* start(saved);
        return saved;
      }).pipe(Effect.uninterruptible);
    const ingestEvent = (
      event: PlatformEvent,
      admission?: MetricEventAdmission,
      publisher?: MetricPublisher,
    ) =>
      Effect.gen(function* () {
        const control = controls.get(event.sourceId);
        const result = yield* repository.ingest({
          kind: "event",
          event,
          admission,
          publisher,
        });
        if (
          control &&
          result.accepted !== false &&
          !result.duplicate &&
          (admission?.kind !== "youtubeChatMessage" ||
            admission.data.mode !== "history") &&
          controls.get(event.sourceId) === control &&
          (!admission || admission.isCurrent())
        )
          pollingEvent(control, control.source, event);
        return result;
      });
    const guardedEvent = (
      event: PlatformEvent,
      admission: MetricEventAdmission,
    ) =>
      ingestEvent(event, admission).pipe(
        Effect.map((result) => result.accepted !== false),
      );
    return Metrics.of({
      hypeTrainStatus: repository.hypeTrainStatus,
      resetHypeTrain: repository.resetHypeTrain,
      connection: (provider, healthy) =>
        Effect.sync(() => {
          if (provider === "youtube") return;
          if (connections.get(provider) === healthy) return;
          connections.set(provider, healthy);
          if (provider === "kick") metadataContinuity = randomUUID();
          const control = controls.get(provider);
          if (control) {
            control.healthy = healthy;
            // Reconcile once after either loss or recovery of event delivery.
            control.state = "unknown";
            control.revision++;
            resetViewerContinuity(control);
            Queue.offerUnsafe(control.wake, undefined);
          }
        }),
      snapshot,
      configure: (input, credentials) =>
        lock.withPermit(
          Effect.gen(function* () {
            const source = yield* attempt(() => validateSource(input));
            const secret =
              credentials === undefined
                ? undefined
                : yield* attempt(() => {
                    const value =
                      Schema.decodeUnknownSync(CredentialsSchema)(credentials);
                    if (
                      value.accessToken.length > 8192 ||
                      (value.clientId?.length ?? 0) > 200 ||
                      /[\r\n]/.test(value.accessToken) ||
                      /[\r\n]/.test(value.clientId ?? "")
                    )
                      throw new Error("Invalid source credentials");
                    return value;
                  });
            // Stop the old fiber before changing account namespaces. Interrupted fetches are aborted.
            const previous = (yield* repository.sources).find(
              (item) => item.id === source.id,
            );
            return yield* saveSource(source, previous, secret);
          }),
        ),
      configureWebhookSource: (
        defaults,
        restoreMissingEventDefinitions = false,
        restoreMissingEventFields = false,
      ) =>
        lock.withPermit(
          Effect.gen(function* () {
            const initial = yield* attempt(() => validateSource(defaults));
            if (initial.kind !== "custom" || initial.transport !== "push")
              return yield* Effect.fail(
                new MetricsError({
                  message: "Webhook sources must be custom push sources",
                }),
              );
            const previous = (yield* repository.sources).find(
              (source) => source.id === initial.id,
            );
            if (
              previous &&
              (previous.kind !== "custom" || previous.transport !== "push")
            )
              return yield* Effect.fail(
                new MetricsError({
                  message: "An existing non-webhook source uses this identity",
                }),
              );
            const source = previous
              ? yield* attempt(() =>
                  validateSource({
                    ...previous,
                    enabled:
                      restoreMissingEventDefinitions ||
                      restoreMissingEventFields
                        ? previous.enabled
                        : initial.enabled,
                    ...(restoreMissingEventDefinitions ||
                    restoreMissingEventFields
                      ? {
                          eventDefinitions: [
                            ...(previous.eventDefinitions ?? []).map(
                              (existing) => {
                                const provider = initial.eventDefinitions?.find(
                                  (definition) =>
                                    definition.type === existing.type,
                                );
                                if (!restoreMissingEventFields || !provider)
                                  return existing;
                                return appendMissingWebhookDefinitionFields(
                                  existing,
                                  provider,
                                );
                              },
                            ),
                            ...(restoreMissingEventDefinitions
                              ? (initial.eventDefinitions ?? [])
                              : []
                            ).filter(
                              (definition) =>
                                !previous.eventDefinitions?.some(
                                  (existing) =>
                                    existing.type === definition.type,
                                ),
                            ),
                          ],
                        }
                      : {}),
                  }),
                )
              : initial;
            return yield* saveSource(source, previous);
          }),
        ),
      remove: (id) =>
        lock.withPermit(
          Effect.gen(function* () {
            const source = (yield* repository.sources).find(
              (source) => source.id === id,
            );
            if (!source || source.kind !== "custom")
              return yield* Effect.fail(
                new MetricsError({
                  message: "Only existing custom sources can be removed",
                }),
              );
            const worker = workers.get(source.id);
            if (worker) {
              yield* Fiber.interrupt(worker);
              workers.delete(source.id);
            }
            yield* repository
              .remove(source.id)
              .pipe(
                Effect.onError(() => (worker ? start(source) : Effect.void)),
              );
            generations.delete(source.id);
            vault.delete(source.id);
          }).pipe(Effect.uninterruptible),
        ),
      ingest: (batch) =>
        Effect.suspend(() =>
          admitPush(
            batch.sourceId,
            repository.ingest({ kind: "batch", batch }),
          ),
        ),
      guardedEvent,
      guardedMetadata: (event, admission) =>
        Effect.suspend(() => {
          const continuity = metadataContinuity;
          return guardedEvent(event, {
            ...admission,
            kind: "metadata",
            data: { continuity },
            isCurrent: () =>
              metadataContinuity === continuity && admission.isCurrent(),
          });
        }),
      event: (event, publisher) =>
        Effect.gen(function* () {
          if (
            isYoutubeBroadcastEvent(event.type) ||
            isYoutubeMembershipEvent(event.type) ||
            isYoutubePollEvent(event.type) ||
            isYoutubeModeEvent(event.type) ||
            isYoutubeModerationEvent(event.type) ||
            isYoutubeChatMessageEvent(event.type) ||
            isYoutubePresenceEvent(event.type) ||
            isYoutubeNewSubscriberEvent(event.type) ||
            (event.sourceId === "youtube" &&
              isYoutubeChatMessageType(event.type)) ||
            (event.sourceId === "youtube" &&
              isYoutubeModerationType(event.type)) ||
            (event.sourceId === "youtube" && isYoutubeModeType(event.type)) ||
            (event.sourceId === "youtube" && event.type === "pollEvent")
          )
            return yield* Effect.fail(
              new MetricsError({
                message:
                  "YouTube source observations require authenticated account intake.",
              }),
            );
          if (event.test) return { duplicate: false, test: true };
          return yield* admitPush(
            event.sourceId,
            ingestEvent(event, undefined, publisher),
          );
        }),
      variables: repository.variables,
    });
  }),
);
