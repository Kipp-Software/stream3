import { awaitActivation } from "../activation.ts";
import type { SupporterAdmission } from "../developer/supporter-events.ts";
import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Semaphore from "effect/Semaphore";
import {
  type IntegrationConfiguration,
  type IntegrationRemoval,
  integrationProviderForId,
  isStudioApp,
  studioApps,
  needsAccessKey,
  connectorProvider,
  maxDiscordConnections,
  type IntegrationConnection,
  type SourceConfig,
  type PlatformEvent,
  type AutomationInput,
} from "@stream3/contracts";
import {
  discordConnectionNames,
  discordRevisionSequence,
  integrationConnections,
} from "./schema.ts";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import {
  external,
  workflow,
  type Workflow,
  type WorkflowError,
} from "@stream3/workflows";
import { OperationError, RequestError } from "@stream3/workflows/errors";

import {
  systemPluginWebhookVault,
  type PluginWebhookVault,
} from "../plugins/vault.ts";
import { studioSession } from "./studio-session.ts";
import { joystickCounter } from "./joystick-tips.ts";
import {
  joystickAccess,
  joystickGrant,
  joystickGrantPrefix,
  RenewalDue,
} from "./joystick-authorization.ts";
import { integrationLifecycle } from "./lifecycle.ts";
import {
  connectorSession,
  type ConnectorTransport,
  type ConnectorExecute,
} from "./connector-session.ts";
import { integrationSocket } from "./socket.ts";
import {
  DiscordDeliveryError,
  type DiscordMessageOptions,
  discordWebhookUrl,
  sendDiscord,
  streamlabsEventDefinitions,
} from "./providers.ts";
import { effectApiRouter, type RouteHandlers } from "../api-router.ts";

type Row = typeof integrationConnections.$inferSelect;
const integrationSource = (row: Row): SourceConfig => ({
  id: row.id,
  kind: "custom",
  enabled: row.enabled,
  transport: "push",
  accountId: row.accountId,
  intervalMs: 60000,
  capabilities: [],
  ...(row.id === "streamlabs"
    ? { eventDefinitions: streamlabsEventDefinitions }
    : {}),
});
export function makeIntegrations(
  store: { orm: EffectSQLiteNodeDatabase; hostId: string },
  options: {
    ingest: (
      event: PlatformEvent,
      owner: Extract<SupporterAdmission, { kind: "socket" }>,
    ) => Workflow<unknown>;
    acceptInputs: (
      inputs: readonly AutomationInput[],
      observedAt: number,
    ) => Workflow<unknown>;
    configureSource: (
      source: SourceConfig,
      restoreMissingEventDefinitions?: boolean,
      restoreMissingEventFields?: boolean,
    ) => Workflow<unknown>;
    vault?: PluginWebhookVault;
    connect?: typeof integrationSocket;
    transport?: ConnectorTransport;
    send?: typeof sendDiscord;
  },
) {
  return Effect.gen(function* () {
    const vault = options.vault ?? systemPluginWebhookVault(store.hostId);
    const scope = yield* Effect.scope;
    const lock = yield* Semaphore.make(1);
    const workers = new Map<string, Fiber.Fiber<void, never>>();
    const executors = new Map<string, ConnectorExecute>();
    const activeSends = new Map<string, Set<AbortController>>();
    let activeSendCount = 0;
    const discordRevisions = new Map<
      string,
      { revision: number; secretRef: string | null }
    >();
    // Allocate inside the write transaction. Keep one counter across deletion
    // and restart, advancing past any existing webhook's pre-sequence revision.
    const nextDiscordRevision = (previous: number) =>
      store.orm
        .insert(discordRevisionSequence)
        .values({ slot: 1, revision: previous + 1 })
        .onConflictDoUpdate({
          target: discordRevisionSequence.slot,
          set: {
            revision: sql`max(${discordRevisionSequence.revision}, ${previous}) + 1`,
          },
        })
        .returning()
        .pipe(Effect.map(([row]) => row.revision));
    const abortSends = (id: string) => {
      for (const controller of activeSends.get(id) ?? []) controller.abort();
    };
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        for (const id of activeSends.keys()) abortSends(id);
        activeSends.clear();
      }),
    );
    const states = new Map<
      string,
      Pick<IntegrationConnection, "status" | "error">
    >();
    const metadata = (
      row: Row,
      name?: string | null,
    ): IntegrationConnection => ({
      id: row.id,
      provider: integrationProviderForId(row.id)!,
      name: isStudioApp(row.id)
        ? studioApps[row.id]
        : row.id === "streamlabs-desktop"
          ? "Streamlabs Desktop"
          : row.id === "joysticktv"
            ? "JoystickTV"
            : row.id === "streamelements"
              ? "StreamElements"
              : row.id === "streamlabs"
                ? "Streamlabs"
                : name!,
      accountId: row.accountId,
      revision: row.revision,
      enabled: row.enabled,
      hasToken: !!row.secretRef,
      ...(row.id === "joysticktv"
        ? { automaticRenewal: !!row.secretRef?.startsWith(joystickGrantPrefix) }
        : {}),
      ...(states.get(row.id) ?? {
        status: row.enabled ? "connecting" : "disabled",
        error: null,
      }),
    });
    const lifecycles = new Map<
      string,
      ReturnType<typeof integrationLifecycle>
    >();
    const generations = new Map<string, string>();
    const restart = (row: Row) =>
      Effect.gen(function* () {
        const generation = randomUUID();
        generations.set(row.id, generation);
        executors.delete(row.id);
        const previous = workers.get(row.id);
        if (previous) yield* Fiber.interrupt(previous);
        workers.delete(row.id);
        states.set(row.id, {
          status: row.enabled ? "connecting" : "disabled",
          error: null,
        });
        const provider = integrationProviderForId(row.id);
        if (provider === "streamelements" || provider === "streamlabs")
          yield* options.configureSource(integrationSource(row));
        if (provider === "discord") {
          if (!row.enabled) return;
          const token = row.secretRef
            ? yield* external(() => vault.read(row.secretRef!))
            : null;
          states.set(
            row.id,
            token
              ? { status: "connected", error: null }
              : {
                  status: "auth-required",
                  error: "Save integration credentials to reconnect.",
                },
          );
          return;
        }
        if (!provider)
          return yield* Effect.fail(
            new RequestError("Unknown integration connection."),
          );
        let lifecycle = lifecycles.get(row.id);
        if (!lifecycle) {
          lifecycle = integrationLifecycle(
            provider,
            options.acceptInputs,
            () => {
              states.set(row.id, {
                status: "degraded",
                error:
                  "Connection event admission is paused; retrying after durable intake recovers.",
              });
            },
          );
          lifecycles.set(row.id, lifecycle);
        }
        const transitions = lifecycle;
        const worker = Effect.gen(function* () {
          // Complete any interrupted observation before recording the old session's
          // loss. Direct journal admission also works after its tip source is disabled.
          yield* transitions.lost(row.enabled ? "reconfigured" : "disabled");
          if (!row.enabled) {
            states.set(row.id, { status: "disabled", error: null });
            return;
          }
          const managed =
            provider === "joysticktv" &&
            row.secretRef?.startsWith(joystickGrantPrefix);
          const credential =
            !managed && row.secretRef && needsAccessKey(provider)
              ? yield* external(() => vault.read(row.secretRef!))
              : "";
          if (
            credential === null ||
            (!managed && !credential && needsAccessKey(provider))
          ) {
            states.set(row.id, {
              status: "auth-required",
              error: "Save integration credentials to reconnect.",
            });
            return;
          }
          let failures = 0;
          let gap: string | null = null;
          let activeSession: string | null = null;
          while (true) {
            states.set(row.id, { status: "connecting", error: gap });
            const access = managed
              ? yield* joystickAccess(
                  vault,
                  row.secretRef!,
                  options.transport?.request,
                )
              : undefined;
            const token = access?.token ?? credential;
            const sessionId = randomUUID();
            activeSession = sessionId;
            const health: Parameters<typeof integrationSocket>[0]["health"] = (
              status,
              error,
            ) =>
              workflow(
                Effect.gen(function* () {
                  if (
                    generations.get(row.id) !== generation ||
                    activeSession !== sessionId
                  )
                    return;
                  if (status === "connected") {
                    yield* transitions.ready({
                      accountId: row.accountId,
                      sessionId,
                    });
                    failures = 0;
                  }
                  states.set(row.id, { status, error: error ?? gap });
                }),
              );
            const ready = (execute: ConnectorExecute) =>
              workflow(
                Effect.gen(function* () {
                  yield* health("connected", null);
                  if (
                    generations.get(row.id) === generation &&
                    activeSession === sessionId
                  )
                    executors.set(row.id, execute);
                }),
              );
            const result = yield* (
              isStudioApp(provider)
                ? studioSession({
                    provider,
                    token: token ?? "",
                    vault,
                    dial: options.transport?.dial,
                    accept: options.acceptInputs,
                    ready,
                  })
                : provider === "joysticktv" || provider === "streamlabs-desktop"
                  ? connectorSession({
                      ...options.transport,
                      renewAt: access?.renewAt,
                      counter: (op, current) =>
                        joystickCounter(
                          store.orm,
                          op,
                          () =>
                            current() &&
                            generations.get(row.id) === generation &&
                            activeSession === sessionId,
                        ),
                      provider,
                      accountId: row.accountId,
                      token,
                      accept: options.acceptInputs,
                      ready,
                    })
                  : (options.connect ?? integrationSocket)({
                      health,
                      provider,
                      accountId: row.accountId,
                      token,
                      ingest: (event) =>
                        Effect.suspend(() =>
                          generations.get(row.id) === generation &&
                          activeSession === sessionId
                            ? options.ingest(event, {
                                kind: "socket",
                                provider,
                                connectionId: row.id,
                                revision: row.revision,
                                isCurrent: () =>
                                  generations.get(row.id) === generation &&
                                  activeSession === sessionId,
                              })
                            : Effect.fail(
                                new RequestError(
                                  "Integration session changed",
                                  409,
                                ),
                              ),
                        ),
                    })
            ).pipe(
              Effect.as(null),
              Effect.catch((error) => Effect.succeed(error)),
            );
            activeSession = null;
            executors.delete(row.id);
            const authenticationFailed =
              result instanceof RequestError && result.status === 401;
            gap = result?.message ?? "Integration disconnected; reconnecting.";
            if (result instanceof RenewalDue) {
              yield* transitions.lost("renewal");
              gap = null;
              continue;
            }
            yield* transitions.lost(
              authenticationFailed ? "authentication" : "transport",
            );
            states.set(row.id, {
              status: authenticationFailed ? "auth-required" : "degraded",
              error: gap,
            });
            if (authenticationFailed) return;
            yield* Effect.sleep(
              Math.min(60000, 5000 * 2 ** Math.min(failures++, 4)),
            );
          }
        }).pipe(
          Effect.catch((error) =>
            Effect.sync(() => {
              states.set(row.id, {
                status:
                  error instanceof RequestError && error.status === 401
                    ? "auth-required"
                    : "degraded",
                error: error.message,
              });
            }),
          ),
          // A session can dispatch external commands. Retire its authority
          // on every terminal exit and require explicit recovery on defects.
          Effect.onExit((exit) =>
            Effect.sync(() => {
              if (generations.get(row.id) !== generation) return;
              generations.delete(row.id);
              executors.delete(row.id);
              if (Exit.isFailure(exit))
                states.set(row.id, {
                  status: "degraded",
                  error:
                    "Integration session stopped unexpectedly. Reconnect this integration.",
                });
            }),
          ),
        );
        workers.set(
          row.id,
          yield* Effect.forkIn(Effect.andThen(awaitActivation, worker), scope),
        );
      });
    const list = workflow(
      store.orm
        .select({
          row: integrationConnections,
          name: discordConnectionNames.name,
        })
        .from(integrationConnections)
        .leftJoin(
          discordConnectionNames,
          eq(discordConnectionNames.connectionId, integrationConnections.id),
        )
        .pipe(
          Effect.map((rows) => ({
            connections: rows.map(({ row, name }) => metadata(row, name)),
          })),
        ),
    );
    const save = (input: IntegrationConfiguration) =>
      lock.withPermit(
        workflow(
          Effect.gen(function* () {
            if (integrationProviderForId(input.id) !== input.provider)
              return yield* Effect.fail(
                new RequestError(
                  "Integration identity does not match its provider.",
                ),
              );
            if (
              isStudioApp(input.provider) &&
              (input.accountId !== "" ||
                (!needsAccessKey(input.provider) && input.token !== undefined))
            )
              return yield* Effect.fail(
                new RequestError(
                  "Use this application's local connection settings.",
                ),
              );
            if (
              input.joystickClientId &&
              (input.provider !== "joysticktv" || !input.token)
            )
              return yield* Effect.fail(
                new RequestError(
                  "Enter the JoystickTV refresh token for this public client.",
                ),
              );
            if (input.provider !== "discord" && input.name !== undefined)
              return yield* Effect.fail(
                new RequestError(
                  "Only Discord webhooks have editable connection names.",
                ),
              );
            if (
              input.provider === "streamelements" &&
              input.enabled &&
              !/^[a-f0-9]{24}$/i.test(input.accountId)
            )
              return yield* Effect.fail(
                new RequestError("Enter your StreamElements channel ID."),
              );
            if (
              input.provider === "joysticktv" &&
              input.enabled &&
              !/^[a-zA-Z0-9_-]+$/.test(input.accountId)
            )
              return yield* Effect.fail(
                new RequestError("Enter the JoystickTV channel ID."),
              );
            if (
              input.provider === "streamlabs-desktop" &&
              input.accountId !== ""
            )
              return yield* Effect.fail(
                new RequestError("Streamlabs Desktop uses a local connection."),
              );
            if (input.provider === "discord" && input.token)
              yield* Effect.try({
                try: () => discordWebhookUrl(input.token!),
                catch: () =>
                  new RequestError("Enter a valid Discord webhook URL."),
              });
            const [previous] = yield* store.orm
              .select()
              .from(integrationConnections)
              .where(eq(integrationConnections.id, input.id));
            if ((previous?.revision ?? 0) !== input.expectedRevision)
              return yield* Effect.fail(
                new RequestError(
                  "Integration settings changed. Refresh before saving.",
                  409,
                ),
              );
            if (
              input.restoreMissingEventDefinitions ||
              input.restoreMissingEventFields
            ) {
              if (
                !previous ||
                input.provider !== "streamlabs" ||
                input.token !== undefined ||
                input.name !== undefined ||
                input.enabled !== previous.enabled ||
                input.accountId !== previous.accountId
              )
                return yield* Effect.fail(
                  new RequestError(
                    "Add event types or fields requires an existing Streamlabs connection with unchanged settings",
                  ),
                );
              yield* options
                .configureSource(
                  integrationSource(previous),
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
            const [previousName] = yield* store.orm
              .select()
              .from(discordConnectionNames)
              .where(eq(discordConnectionNames.connectionId, input.id));
            const name =
              input.name?.trim() ??
              previousName?.name ??
              (input.id === "discord" ? "Discord" : undefined);
            if (input.provider === "discord" && (!name || name.length > 80))
              return yield* Effect.fail(
                new RequestError("Enter a webhook name up to 80 characters."),
              );
            if (!previous && input.provider === "discord") {
              const rows = yield* store.orm
                .select({ id: integrationConnections.id })
                .from(integrationConnections);
              if (
                rows.filter(
                  (row) => integrationProviderForId(row.id) === "discord",
                ).length >= maxDiscordConnections
              )
                return yield* Effect.fail(
                  new RequestError(
                    "Remove a saved Discord webhook before adding another (limit 32).",
                  ),
                );
            }
            if (
              input.provider === "joysticktv" &&
              previous &&
              input.accountId !== previous.accountId &&
              !input.token
            )
              return yield* Effect.fail(
                new RequestError(
                  "Enter new authorization for the selected JoystickTV channel.",
                ),
              );
            const secretRef = input.token
              ? input.joystickClientId
                ? joystickGrantPrefix + randomUUID()
                : `integration:${input.id}:${randomUUID()}`
              : (previous?.secretRef ?? null);
            if (input.enabled && !secretRef && needsAccessKey(input.provider))
              return yield* Effect.fail(
                new RequestError(
                  "Save credentials before enabling this integration.",
                ),
              );
            if (input.token)
              yield* external(() =>
                vault.write(
                  secretRef!,
                  input.joystickClientId
                    ? joystickGrant(input.joystickClientId, input.token!)
                    : input.token!,
                ),
              );
            const next = yield* store.orm
              .transaction(() =>
                Effect.gen(function* () {
                  const [current] = yield* store.orm
                    .select()
                    .from(integrationConnections)
                    .where(eq(integrationConnections.id, input.id));
                  if ((current?.revision ?? 0) !== input.expectedRevision)
                    return yield* Effect.fail(
                      new RequestError(
                        "Integration settings changed. Refresh before saving.",
                        409,
                      ),
                    );
                  if (!current && input.provider === "discord") {
                    const rows = yield* store.orm
                      .select({ id: integrationConnections.id })
                      .from(integrationConnections);
                    if (
                      rows.filter(
                        (row) => integrationProviderForId(row.id) === "discord",
                      ).length >= maxDiscordConnections
                    )
                      return yield* Effect.fail(
                        new RequestError(
                          "Remove a saved Discord webhook before adding another (limit 32).",
                        ),
                      );
                  }
                  const next: Row = {
                    id: input.id,
                    accountId: input.accountId,
                    enabled: input.enabled,
                    revision:
                      input.provider === "discord"
                        ? yield* nextDiscordRevision(input.expectedRevision)
                        : input.expectedRevision + 1,
                    secretRef,
                  };
                  yield* store.orm
                    .insert(integrationConnections)
                    .values(next)
                    .onConflictDoUpdate({
                      target: integrationConnections.id,
                      set: next,
                    });
                  if (input.provider === "discord")
                    yield* store.orm
                      .insert(discordConnectionNames)
                      .values({ connectionId: input.id, name: name! })
                      .onConflictDoUpdate({
                        target: discordConnectionNames.connectionId,
                        set: { name: name! },
                      });
                  return next;
                }),
              )
              .pipe(
                Effect.onError(() =>
                  input.token
                    ? external(() => vault.remove(secretRef!)).pipe(
                        Effect.ignore,
                      )
                    : Effect.void,
                ),
              );
            if (input.provider === "discord") {
              discordRevisions.set(next.id, {
                revision: next.revision,
                secretRef: next.secretRef,
              });
              abortSends(next.id);
            }
            yield* restart(next).pipe(
              Effect.catch((error) =>
                Effect.sync(() =>
                  states.set(next.id, {
                    status: "degraded",
                    error: error.message,
                  }),
                ),
              ),
            );
            if (input.token && previous?.secretRef)
              yield* external(() => vault.remove(previous.secretRef!)).pipe(
                Effect.ignore,
              );
            return metadata(next, name);
          }),
        ),
      );
    let pendingSaves = 0;
    // Admission transfers ownership to the service. A disconnected caller stops
    // waiting, but cannot abandon a committed configuration or release its lock.
    // The owning scope still interrupts work during shutdown; startup reconciles
    // the persisted configuration before starting sockets again.
    const ownedMutation = <A>(operation: Workflow<A>) =>
      Effect.uninterruptibleMask((restore) =>
        Effect.gen(function* () {
          if (pendingSaves >= 16)
            return yield* Effect.fail(
              new RequestError(
                "Integration settings are busy. Try again shortly.",
                429,
              ),
            );
          pendingSaves++;
          const saving = yield* Effect.forkIn(
            Effect.interruptible(operation).pipe(
              Effect.ensuring(
                Effect.sync(() => {
                  pendingSaves--;
                }),
              ),
            ),
            scope,
          );
          return yield* restore(Fiber.join(saving));
        }),
      );
    const configure = (input: IntegrationConfiguration) =>
      ownedMutation(save(input));
    const remove = (input: IntegrationRemoval) =>
      ownedMutation(
        lock.withPermit(
          workflow(
            Effect.gen(function* () {
              if (integrationProviderForId(input.id) !== "discord")
                return yield* Effect.fail(
                  new RequestError(
                    "Only saved Discord webhooks can be removed here.",
                  ),
                );
              const row = yield* store.orm.transaction(() =>
                Effect.gen(function* () {
                  const [current] = yield* store.orm
                    .select()
                    .from(integrationConnections)
                    .where(eq(integrationConnections.id, input.id));
                  if (!current || current.revision !== input.expectedRevision)
                    return yield* Effect.fail(
                      new RequestError(
                        "Integration settings changed. Refresh before removing.",
                        409,
                      ),
                    );
                  // Revoke local use before keychain cleanup. A failure preserves a disabled, recoverable row.
                  const revision = yield* nextDiscordRevision(current.revision);
                  yield* store.orm
                    .update(integrationConnections)
                    .set({ enabled: false, revision })
                    .where(eq(integrationConnections.id, input.id));
                  return { revision, secretRef: current.secretRef };
                }),
              );
              discordRevisions.delete(input.id);
              abortSends(input.id);
              states.set(input.id, { status: "disabled", error: null });
              if (row.secretRef)
                yield* external(() => vault.remove(row.secretRef!));
              const deleted = yield* store.orm.transaction(() =>
                store.orm
                  .delete(integrationConnections)
                  .where(
                    and(
                      eq(integrationConnections.id, input.id),
                      eq(integrationConnections.revision, row.revision),
                    ),
                  )
                  .returning({ id: integrationConnections.id }),
              );
              if (!deleted.length)
                return yield* Effect.fail(
                  new RequestError(
                    "Integration settings changed. Refresh before removing.",
                    409,
                  ),
                );
              states.delete(input.id);
              return { ok: true as const };
            }),
          ),
        ),
      );
    const discord = (
      connectionId: string,
      content: string,
      messageOptions: DiscordMessageOptions = {},
    ) =>
      workflow(
        Effect.gen(function* () {
          if (integrationProviderForId(connectionId) !== "discord")
            return yield* Effect.fail(
              new DiscordDeliveryError(
                "failure",
                "Select a saved Discord webhook in this action.",
              ),
            );
          const [row] = yield* store.orm
            .select()
            .from(integrationConnections)
            .where(eq(integrationConnections.id, connectionId));
          if (!row?.enabled || !row.secretRef)
            return yield* Effect.fail(
              new DiscordDeliveryError(
                "failure",
                "This Discord webhook is missing or disconnected. Choose an available webhook or reconnect it in Connections.",
              ),
            );
          const secret = yield* external(() => vault.read(row.secretRef!));
          if (!secret)
            return yield* Effect.fail(
              new DiscordDeliveryError(
                "failure",
                "Discord credentials are unavailable. Reconnect the integration.",
              ),
            );
          return yield* external(async (signal) => {
            if (
              (messageOptions.attachment &&
                (messageOptions.attachment.expectedRevision !== row.revision ||
                  !messageOptions.attachment.valid())) ||
              discordRevisions.get(connectionId)?.revision !== row.revision ||
              discordRevisions.get(connectionId)?.secretRef !== row.secretRef
            )
              throw new DiscordDeliveryError(
                "failure",
                "Discord connection changed. Submit again using the current connection.",
              );
            if (activeSendCount >= 32)
              throw new DiscordDeliveryError(
                "failure",
                "Discord delivery is busy. Try again after active messages finish.",
              );
            const controller = new AbortController();
            const sends =
              activeSends.get(connectionId) ?? new Set<AbortController>();
            activeSends.set(connectionId, sends);
            sends.add(controller);
            activeSendCount++;
            try {
              return await (options.send ?? sendDiscord)(
                secret,
                content,
                AbortSignal.any([signal, controller.signal]),
                undefined,
                messageOptions,
              );
            } finally {
              sends.delete(controller);
              activeSendCount--;
              if (!sends.size) activeSends.delete(connectionId);
            }
          });
        }),
      );
    const rows = yield* store.orm.select().from(integrationConnections);
    for (const row of rows)
      if (integrationProviderForId(row.id) === "discord")
        discordRevisions.set(row.id, {
          revision: row.revision,
          secretRef: row.secretRef,
        });
    for (const row of rows)
      yield* restart(row).pipe(
        Effect.catch(() =>
          Effect.sync(() =>
            states.set(row.id, {
              status: "auth-required",
              error: "Integration credentials are unavailable.",
            }),
          ),
        ),
      );
    const router = effectApiRouter<WorkflowError>({
      "/api/integrations/list": () => list,
      "/api/integrations/configure": configure,
      "/api/integrations/remove": remove,
    } satisfies RouteHandlers<"integrations">);
    const execute: ConnectorExecute = (operation) =>
      Effect.suspend(() => {
        const owner = executors.get(connectorProvider(operation.type));
        return owner
          ? owner(operation)
          : Effect.fail(
              new OperationError(
                "failure",
                "Connect the integration before running this operation.",
              ),
            );
      });
    return {
      list,
      configure,
      remove,
      discord,
      execute,
      request: router.request,
    };
  }).pipe(workflow);
}
