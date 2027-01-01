import {
  type PluginRelayRegistration,
  type WebhookProvider,
  type WebhookHeaders,
  validatePluginJson,
  pluginWebhookKey,
  nativeWebhookProviders,
  nativeWebhookIdentity,
  type ApiInput,
  type SourceConfig,
  type PlatformEvent,
  type PluginSource,
} from "@stream3/contracts";
import { sqliteTable, text } from "drizzle-orm/sqlite-core";
import { createHash, randomUUID } from "node:crypto";
import { asc, count, eq, getTableColumns, sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Semaphore from "effect/Semaphore";

import { communityPlugins, pluginWebhooks } from "./schema.ts";
import { metricSources, latestCustomEvents } from "../event-schema.ts";
import { RequestError } from "@stream3/workflows/errors";
import {
  external,
  projectionWriter,
  workflow,
  type DatabaseConnection,
  type ProjectionDraft,
  type Workflow,
} from "@stream3/workflows";
import { AutomationInputAdmissionError } from "../activity-journal.ts";
import { Metrics } from "../metrics/service.ts";

import { signedWebhookDefinitions } from "@stream3/providers/signed-webhooks";
import { kofiEventDefinitions } from "@stream3/providers/kofi";
import {
  normalizePluginWebhook,
  verifyWebhookBearer,
} from "@stream3/providers/webhooks";
import type { PluginWebhookVault } from "./vault.ts";

export const pluginWebhookId = (pluginId: string, sourceId: string) =>
  `wh_${createHash("sha256")
    .update(pluginWebhookKey(pluginId, sourceId))
    .digest("hex")
    .slice(0, 32)}`;
export type PluginWebhookConfiguration =
  ApiInput<"/api/plugins/webhooks/configure">;
type Row = typeof pluginWebhooks.$inferSelect;
const webhookPublisher = (row: Row) =>
  row.provider === "generic"
    ? {
        kind: "custom-webhook" as const,
        sourceId: row.id,
        revision: row.revision,
      }
    : {
        kind: "webhook" as const,
        provider: row.provider,
        connectionId: row.id,
        revision: row.revision,
      };
const metadata = ({ secretRef, ...row }: Row) => ({
  ...row,
  hasToken: secretRef !== null,
});
// Disabled webhook metadata keeps the revision and relay inbox addressable.
// Failures after committing a revocation must remain retryable on restart.
const retirements = sqliteTable("plugin_webhook_retirements", {
  id: text().primaryKey(),
  secret: text(),
});
function relayEvent(id: string, value: unknown): PlatformEvent {
  const input = validatePluginJson(value);
  if (Buffer.byteLength(JSON.stringify(input)) > 65536)
    throw new RequestError("Webhook event exceeds 64 KiB", 413);
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new RequestError("Invalid relay event");
  if (
    Object.keys(input).some(
      (key) =>
        !["id", "sourceId", "type", "observedAt", "payload", "test"].includes(
          key,
        ),
    ) ||
    input.sourceId !== id ||
    typeof input.id !== "string" ||
    !input.id ||
    input.id.length > 200 ||
    typeof input.type !== "string" ||
    !/^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*$/.test(input.type) ||
    input.type.length > 120 ||
    typeof input.observedAt !== "number" ||
    !Number.isSafeInteger(input.observedAt) ||
    input.observedAt < 0 ||
    (input.test !== undefined && typeof input.test !== "boolean") ||
    input.payload === undefined
  )
    throw new RequestError("Invalid normalized relay event");
  return {
    id: input.id,
    sourceId: id,
    type: input.type,
    observedAt: input.observedAt,
    payload: input.payload,
    ...(input.test === true ? { test: true } : {}),
  };
}

/** One host owner serializes configuration with authenticated event commits.
 * Incoming overload is rejected for provider retry, never silently discarded. */
export function makePluginWebhooks(
  store: { orm: DatabaseConnection["Service"] },
  vault: PluginWebhookVault,
  accepting: () => boolean = () => true,
) {
  return Effect.gen(function* () {
    const metrics = yield* Metrics;
    yield* store.orm.run(
      sql`CREATE TABLE IF NOT EXISTS plugin_webhook_retirements(id TEXT PRIMARY KEY, secret TEXT)`,
    );
    const lastVerified = new Map<string, number>();
    const admit = Effect.fn(function* (row: Row, event: PlatformEvent) {
      if (!accepting())
        return yield* Effect.fail(
          new RequestError("Live maintenance is in progress", 503),
        );
      const result = yield* metrics
        .event(event, { ...webhookPublisher(row), isCurrent: accepting })
        .pipe(
          Effect.mapError((error) =>
            !accepting()
              ? new RequestError("Live maintenance is in progress", 503)
              : error.admissionReason
                ? new AutomationInputAdmissionError(
                    error.admissionReason,
                    error.message,
                  )
                : new RequestError(error.message, error.retryable ? 503 : 400),
          ),
        );
      if (event.test) lastVerified.set(row.id, Date.now());
      return { duplicate: result.duplicate, ignored: false };
    });
    const displayEpochs = new Map<string, symbol>();
    // Only the current display cache belongs to a credential. Event history,
    // admission receipts and the relay inbox must survive its replacement.
    const resetDisplay = (
      project: ProjectionDraft["project"],
      id: string,
      replace: boolean,
    ) =>
      Effect.gen(function* () {
        if (replace) {
          yield* store.orm
            .delete(latestCustomEvents)
            .where(eq(latestCustomEvents.source, id));
        }
        yield* project(() => {
          if (replace) lastVerified.delete(id);
          displayEpochs.set(id, Symbol());
        });
      });
    const writer = projectionWriter(store.orm, "Webhook configuration");
    const admission = yield* Semaphore.make(16);
    const bounded = <A>(
      run: (commit: typeof writer.transaction) => Workflow<A>,
    ): Workflow<A> =>
      admission
        .withPermitsIfAvailable(1)(writer.exclusive(run))
        .pipe(
          Effect.flatMap((result) =>
            Option.isSome(result)
              ? Effect.succeed(result.value)
              : Effect.fail(
                  new RequestError(
                    "Webhook intake is busy; retry delivery",
                    503,
                  ),
                ),
          ),
        );
    const current = (id: string) =>
      store.orm
        .select()
        .from(pluginWebhooks)
        .where(eq(pluginWebhooks.id, id))
        .pipe(Effect.map((rows) => rows[0]));
    const verify = (input: PluginWebhookConfiguration) =>
      Effect.gen(function* () {
        const id = pluginWebhookId(input.pluginId, input.sourceId);
        const previous = yield* current(id);
        if ((previous?.revision ?? 0) !== input.expectedRevision)
          return yield* Effect.fail(
            new RequestError(
              "Webhook configuration changed; refresh before saving",
              409,
            ),
          );
        if (previous && previous.provider !== input.provider)
          return yield* Effect.fail(
            new RequestError(
              "Webhook provider cannot change for an existing source",
              409,
            ),
          );
        {
          const [plugin] = yield* store.orm
            .select()
            .from(communityPlugins)
            .where(eq(communityPlugins.id, input.pluginId));
          const native = nativeWebhookProviders.some((provider) => {
            const identity = nativeWebhookIdentity(provider);
            return (
              input.pluginId === identity.pluginId &&
              input.sourceId === identity.sourceId &&
              input.provider === provider
            );
          });
          if (
            !native &&
            !plugin?.json?.manifest.sources.some(
              (source) =>
                source.id === input.sourceId &&
                source.kind === "webhook" &&
                source.provider === input.provider,
            )
          )
            return yield* Effect.fail(
              new RequestError(
                "Install the plugin declaring this webhook source first",
                409,
              ),
            );
          const [total] = yield* store.orm
            .select({ value: count() })
            .from(pluginWebhooks);
          if (!previous && total.value >= 64)
            return yield* Effect.fail(
              new RequestError(
                "Webhook configuration limit reached (64 maximum)",
                409,
              ),
            );
        }
        return previous;
      });
    const credential = (id: string) =>
      Effect.gen(function* () {
        const row = yield* current(id);
        if (!row?.enabled || !row.secretRef)
          return yield* Effect.fail(
            new RequestError("Webhook source is not enabled", 404),
          );
        const token = yield* external(() => vault.read(row.secretRef!));
        if (!token)
          return yield* Effect.fail(
            new RequestError("Webhook verification token is unavailable", 503),
          );
        return { row, token };
      });
    const cleanup = (only: string) =>
      workflow(
        Effect.gen(function* () {
          for (const { id, secret } of yield* store.orm
            .select()
            .from(retirements)
            .where(eq(retirements.id, only))) {
            if (secret)
              yield* external(() => vault.remove(secret)).pipe(
                Effect.mapError(
                  () =>
                    new RequestError(
                      "Could not remove a saved webhook credential. Check the OS credential store and resume.",
                      503,
                    ),
                ),
              );
            yield* metrics
              .configureWebhookSource({
                id,
                kind: "custom",
                transport: "push",
                enabled: false,
                accountId: "",
                intervalMs: 10000,
                capabilities: [],
              })
              .pipe(
                Effect.mapError(
                  () =>
                    new RequestError(
                      "Could not retire the webhook source. Retry cleanup.",
                      503,
                    ),
                ),
              );
            yield* store.orm.delete(retirements).where(eq(retirements.id, id));
          }
        }),
      );
    // A failed retirement must stay retryable without delaying another app.
    const finishRetirements = (pluginId?: string, bestEffort = false) =>
      workflow(
        Effect.gen(function* () {
          const rows = yield* store.orm
            .select({ id: retirements.id })
            .from(retirements)
            .innerJoin(pluginWebhooks, eq(pluginWebhooks.id, retirements.id))
            .where(
              pluginId ? eq(pluginWebhooks.pluginId, pluginId) : undefined,
            );
          for (const { id } of rows)
            yield* bestEffort ? cleanup(id).pipe(Effect.ignore) : cleanup(id);
        }),
      );
    yield* finishRetirements(undefined, true);
    const changeCatalog = <A>(
      pluginId: string,
      sources: readonly PluginSource[],
      change: (draft: ProjectionDraft) => Workflow<A>,
    ) =>
      bounded((commit) =>
        workflow(
          Effect.gen(function* () {
            const next = yield* commit((draft) =>
              Effect.gen(function* () {
                const result = yield* change(draft);
                const rows = yield* store.orm
                  .select()
                  .from(pluginWebhooks)
                  .where(eq(pluginWebhooks.pluginId, pluginId));
                for (const row of rows) {
                  if (!row.enabled && !row.secretRef) continue;
                  if (
                    nativeWebhookProviders.some(
                      (provider) =>
                        nativeWebhookIdentity(provider).pluginId === pluginId,
                    )
                  )
                    throw new RequestError(
                      "Native connection identities are reserved",
                      409,
                    );
                  if (
                    sources.some(
                      (source) =>
                        source.id === row.sourceId &&
                        source.kind === "webhook" &&
                        source.provider === row.provider,
                    )
                  )
                    continue;
                  yield* store.orm
                    .insert(retirements)
                    .values({ id: row.id, secret: row.secretRef });
                  yield* store.orm
                    .update(pluginWebhooks)
                    .set({
                      enabled: false,
                      secretRef: null,
                      revision: row.revision + 1,
                      updatedAt: Date.now(),
                    })
                    .where(eq(pluginWebhooks.id, row.id));
                  yield* resetDisplay(draft.project, row.id, true);
                }
                return result;
              }),
            );
            yield* finishRetirements(pluginId, true);
            return next;
          }),
        ),
      );
    return {
      changeCatalog,
      finishRetirements: (pluginId: string) =>
        bounded(() => finishRetirements(pluginId)),
      authorizeSocket: (id: string, authorization?: string) =>
        bounded(() =>
          workflow(
            Effect.gen(function* () {
              const { row, token } = yield* credential(id);
              if (row.provider !== "generic")
                throw new RequestError(
                  "Socket delivery requires a generic webhook",
                  403,
                );
              verifyWebhookBearer(
                createHash("sha256").update(token).digest("hex"),
                authorization,
              );
            }),
          ),
        ),
      displayEpoch: (pluginId: string, sourceId: string) =>
        displayEpochs.get(pluginWebhookId(pluginId, sourceId)),
      display: (
        pluginId: string,
        sourceId: string,
        provider: WebhookProvider,
      ) =>
        workflow(
          store.orm
            .select({
              enabled: pluginWebhooks.enabled,
              provider: pluginWebhooks.provider,
              event: getTableColumns(latestCustomEvents),
            })
            .from(pluginWebhooks)
            .leftJoin(
              latestCustomEvents,
              eq(latestCustomEvents.source, pluginWebhooks.id),
            )
            .where(eq(pluginWebhooks.id, pluginWebhookId(pluginId, sourceId)))
            .get()
            .pipe(
              Effect.map((row) =>
                row?.enabled && row.provider === provider
                  ? { enabled: true as const, event: row.event }
                  : { enabled: false as const },
              ),
            ),
        ),
      relayRegistrations: bounded(() =>
        workflow(
          Effect.gen(function* () {
            const rows = yield* store.orm
              .select()
              .from(pluginWebhooks)
              .orderBy(asc(pluginWebhooks.id));
            const sources = new Map(
              (yield* store.orm.select().from(metricSources)).map((source) => [
                source.id,
                source.json,
              ]),
            );
            const result: PluginRelayRegistration[] = [];
            for (const row of rows) {
              const token =
                row.enabled && row.secretRef
                  ? yield* external(() => vault.read(row.secretRef!)).pipe(
                      Effect.catch(() => Effect.succeed(null)),
                    )
                  : null;
              const chatOnlyTypes = sources
                .get(row.id)
                ?.eventDefinitions?.filter((def) => def.intake === "chat")
                .map((def) => def.type);
              result.push({
                ...(chatOnlyTypes?.length ? { chatOnlyTypes } : {}),
                id: row.id,
                provider: row.provider,
                revision: row.revision,
                enabled: row.enabled && !!token,
                ...((row.provider === "patreon" ||
                  row.provider === "fourthwall") &&
                row.enabled &&
                token
                  ? { verificationKey: token }
                  : {}),
                tokenDigest:
                  row.enabled && token
                    ? createHash("sha256").update(token).digest("hex")
                    : "",
              });
            }
            return result;
          }),
        ),
      ),
      acceptRelay: (id: string, revision: number, input: unknown) =>
        bounded(() =>
          workflow(
            Effect.gen(function* () {
              const row = yield* current(id);
              if (!row?.enabled || row.revision !== revision)
                return yield* Effect.fail(
                  new RequestError(
                    "Webhook relay registration is disabled or changed",
                    409,
                  ),
                );
              const event = yield* Effect.try({
                try: () => relayEvent(id, input),
                catch: (error) =>
                  error instanceof RequestError
                    ? error
                    : new RequestError("Invalid relay event"),
              });
              return yield* admit(row, event);
            }),
          ),
        ),
      list: workflow(
        store.orm
          .select({
            ...getTableColumns(pluginWebhooks),
            lastReceived: sql<
              number | null
            >`(select ${latestCustomEvents.received} from ${latestCustomEvents} where ${latestCustomEvents.source} = ${pluginWebhooks.id})`.mapWith(
              Number,
            ),
          })
          .from(pluginWebhooks)
          .orderBy(asc(pluginWebhooks.id))
          .pipe(
            Effect.map((rows) =>
              rows.map(({ lastReceived, ...row }) => ({
                ...metadata(row),
                lastReceivedAt:
                  lastReceived === null && !lastVerified.has(row.id)
                    ? null
                    : new Date(
                        Math.max(
                          lastReceived ?? 0,
                          lastVerified.get(row.id) ?? 0,
                        ),
                      ).toISOString(),
              })),
            ),
          ),
      ),
      configure: (
        input: PluginWebhookConfiguration,
        isCurrent: () => boolean = () => true,
      ) =>
        bounded((commit) =>
          workflow(
            Effect.gen(function* () {
              const checkCurrent = Effect.suspend(() =>
                isCurrent()
                  ? Effect.void
                  : Effect.fail(
                      new RequestError(
                        "Connection setup was cancelled or replaced",
                        409,
                      ),
                    ),
              );
              if (
                input.token !== undefined &&
                (!input.token.trim() ||
                  input.token.length > 4096 ||
                  /[\r\n]/.test(input.token))
              )
                return yield* Effect.fail(
                  new RequestError(
                    "Enter a verification token up to 4096 characters",
                  ),
                );
              const previous = yield* workflow(
                store.orm.transaction(() =>
                  checkCurrent.pipe(Effect.flatMap(() => verify(input))),
                ),
              );
              if (previous) yield* cleanup(previous.id);
              if (
                input.restoreMissingEventDefinitions ||
                input.restoreMissingEventFields
              ) {
                if (
                  !previous ||
                  input.provider === "generic" ||
                  input.token !== undefined ||
                  input.enabled !== previous.enabled
                )
                  return yield* Effect.fail(
                    new RequestError(
                      "Add event types or fields requires an existing provider webhook with unchanged settings",
                    ),
                  );
                yield* metrics
                  .configureWebhookSource(
                    {
                      id: previous.id,
                      kind: "custom",
                      enabled: previous.enabled,
                      transport: "push",
                      accountId: "",
                      intervalMs: 10000,
                      capabilities: [],
                      eventDefinitions:
                        input.provider === "kofi"
                          ? kofiEventDefinitions
                          : signedWebhookDefinitions[input.provider],
                    },
                    input.restoreMissingEventDefinitions === true,
                    input.restoreMissingEventFields === true,
                  )
                  .pipe(
                    Effect.mapError(
                      () =>
                        new RequestError(
                          "Could not add missing event types or fields. Check source event and sample field limits, then retry.",
                        ),
                    ),
                  );
                return metadata(previous);
              }
              const secretRef =
                input.token === undefined
                  ? (previous?.secretRef ?? null)
                  : randomUUID();
              if (input.enabled && !secretRef)
                return yield* Effect.fail(
                  new RequestError(
                    "Set a verification token before enabling this webhook",
                  ),
                );
              if (
                input.token === undefined &&
                input.enabled &&
                secretRef &&
                !(yield* external(() => vault.read(secretRef)))
              )
                return yield* Effect.fail(
                  new RequestError(
                    "Saved verification token is unavailable; enter it again",
                    409,
                  ),
                );
              const row: Row = {
                id: pluginWebhookId(input.pluginId, input.sourceId),
                pluginId: input.pluginId,
                sourceId: input.sourceId,
                provider: input.provider,
                revision: input.expectedRevision + 1,
                enabled: false,
                secretRef,
                updatedAt: Date.now(),
              };
              const disable = workflow(
                commit(({ project }) =>
                  Effect.gen(function* () {
                    yield* checkCurrent;
                    yield* verify(input);
                    yield* store.orm
                      .insert(pluginWebhooks)
                      .values(row)
                      .onConflictDoUpdate({
                        target: pluginWebhooks.id,
                        set: row,
                      })
                      .run();
                    yield* resetDisplay(
                      project,
                      row.id,
                      previous?.secretRef !== secretRef,
                    );
                  }),
                ),
              );
              if (input.token === undefined) yield* disable;
              else
                yield* Effect.uninterruptible(
                  Effect.gen(function* () {
                    // The staged credential must either be attached to a durable
                    // disabled revision or removed before interruption resumes.
                    yield* external(() =>
                      vault.write(secretRef!, input.token!),
                    );
                    yield* disable.pipe(
                      Effect.tapError(() =>
                        external(() => vault.remove(secretRef!)).pipe(
                          Effect.mapError(
                            () =>
                              new RequestError(
                                "Configuration was not saved; staged credential cleanup failed. Check the OS credential store.",
                                503,
                              ),
                          ),
                        ),
                      ),
                    );
                    if (previous?.secretRef)
                      yield* external(() =>
                        vault.remove(previous.secretRef!),
                      ).pipe(
                        Effect.mapError(
                          () =>
                            new RequestError(
                              "Webhook saved disabled; old credential cleanup failed. Check the OS credential store, then refresh and retry.",
                              503,
                            ),
                        ),
                      );
                  }),
                );
              // Registration can now be interrupted and retried from the disabled revision.
              const plugin =
                input.provider === "generic"
                  ? yield* store.orm
                      .select({ json: communityPlugins.json })
                      .from(communityPlugins)
                      .where(eq(communityPlugins.id, input.pluginId))
                      .get()
                  : undefined;
              const declaration = plugin?.json?.manifest.sources.find(
                (s) => s.kind === "webhook" && s.id === input.sourceId,
              );
              const source: SourceConfig = {
                ...(declaration?.kind === "webhook" &&
                declaration.eventDefinitions
                  ? { eventDefinitions: declaration.eventDefinitions }
                  : {}),
                id: row.id,
                kind: "custom",
                enabled: input.enabled,
                transport: "push",
                accountId: "",
                intervalMs: 10000,
                capabilities: [],
                ...(input.provider === "kofi"
                  ? { eventDefinitions: kofiEventDefinitions }
                  : input.provider === "patreon" ||
                      input.provider === "fourthwall"
                    ? {
                        eventDefinitions:
                          signedWebhookDefinitions[input.provider],
                      }
                    : {}),
              };
              yield* metrics
                .configureWebhookSource(source)
                .pipe(
                  Effect.mapError(
                    () =>
                      new RequestError(
                        "Webhook saved disabled; source registration failed. Refresh and retry.",
                        503,
                      ),
                  ),
                );
              const saved = {
                ...row,
                enabled: input.enabled,
                updatedAt: Date.now(),
              };
              yield* workflow(
                store.orm.transaction(() =>
                  Effect.gen(function* () {
                    yield* checkCurrent;
                    const latest = yield* current(row.id);
                    if (latest?.revision !== row.revision)
                      return yield* Effect.fail(
                        new RequestError(
                          "Webhook changed during registration; refresh and retry",
                          409,
                        ),
                      );
                    yield* store.orm
                      .update(pluginWebhooks)
                      .set(saved)
                      .where(eq(pluginWebhooks.id, row.id))
                      .run();
                  }),
                ),
              );
              return metadata(saved);
            }),
          ),
        ),
      accept: (
        id: string,
        body: string,
        authorization?: string,
        headers: WebhookHeaders = {},
      ) =>
        bounded(() =>
          workflow(
            Effect.gen(function* () {
              if (Buffer.byteLength(body) > 65536)
                return yield* Effect.fail(
                  new RequestError("Webhook body exceeds 64 KiB", 413),
                );
              const { row, token } = yield* credential(id);
              const event = yield* Effect.try({
                try: () =>
                  normalizePluginWebhook(
                    row.provider,
                    body,
                    id,
                    createHash("sha256").update(token).digest("hex"),
                    authorization,
                    { key: token, headers },
                  ),
                catch: (error) =>
                  error instanceof RequestError
                    ? error
                    : new RequestError("Invalid webhook payload"),
              });
              if (!event) return { duplicate: false, ignored: true };
              // Metrics.event acknowledges only after its durable event/receipt and
              // alert transaction commits. Retried deliveries use that same receipt.
              return yield* admit(row, event);
            }),
          ),
        ),
    };
  });
}
