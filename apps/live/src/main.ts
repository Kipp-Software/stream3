import { developerLayer } from "./developer.ts";
import { makeActivation } from "@stream3/live/activation";
import { makeOutput } from "./output.ts";
import { LiveAccounts, liveAccountsLayer } from "./accounts.ts";
import { LiveViews, viewsLayer } from "./views.ts";
import { EventResources } from "@stream3/live/event-resources";
import {
  eventResourcesLayer,
  LiveIntegrations,
  integrationsLayer,
  liveIntakeLayer,
} from "./event-services.ts";
import { Playback, playbackLayer } from "./playback.ts";
import { ChatResources } from "@stream3/live/chat/resources";
import { widgetControls } from "@stream3/live/overlay-widgets";
import { installedRenderer } from "./renderer-installation.ts";
import { bindLiveServer, liveLifecycle } from "./lifecycle.ts";
import {
  authorizeLiveAdmin,
  createLiveHttpServer,
  type LiveHttpServices,
} from "./http.ts";
import { localOrigins } from "@stream3/live/local-origin";
import { audienceService } from "@stream3/live/audience-api";
import { userGroupService } from "@stream3/live/user-groups-api";
import { closeSystemVault } from "@stream3/live/system-vault";
import { installationLease } from "@stream3/live/installation-lease";
import { superviseLiveHelper } from "@stream3/live/native-helper";
import { entitled } from "@stream3/live/remote/access";
import { devices } from "@stream3/live/remote/schema";
import { communityPlugins } from "@stream3/live/plugins/schema";
import { effectApiRouter } from "@stream3/live/api-router";
import { interruptCommands } from "@stream3/live/command-journal";
import { workflow, external } from "@stream3/workflows";
import { chatStreamTransport } from "@stream3/live/chat/transport";
import * as Context from "effect/Context";
import * as Layer from "effect/Layer";
import { Metrics } from "@stream3/live/metrics/service";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Cause from "effect/Cause";
import * as Scope from "effect/Scope";
import * as ManagedRuntime from "effect/ManagedRuntime";
import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { DatabaseConnection, databaseLayer } from "@stream3/workflows/database";
import { RequestError } from "@stream3/workflows/errors";
import { liveTransport } from "@stream3/live/transport";
import {
  type PublicationActivation,
  broadcastRetirementBlockedReason,
  decodeInput,
  isMonitorRead,
  type LiveReadPath,
  type LiveState,
  layerVisible,
} from "@stream3/contracts";
import { eq } from "drizzle-orm";
import {
  claimLiveProcess,
  liveAssets,
  livePublications,
  initializeLive,
} from "./persistence.ts";
import type { LiveOptions } from "./options.ts";
import { LiveDevices, devicesLayer } from "./devices.ts";
import { LiveCommunity, communityLayer } from "./community.ts";
import { broadcastLayer } from "./broadcast.ts";
import { LiveAutomation, automationLayer } from "./automations.ts";
import { publishedOverlays } from "./publications.ts";
import { LiveRemote, remoteLayer } from "./remote.ts";
import { LiveControl, controlLayer } from "./control.ts";
import { LiveExecution, executionLayer } from "./execution.ts";

/** A standalone process boundary. Studio is neither a dependency nor a resource owner. */
export async function startLive(options: LiveOptions) {
  localOrigins(options.port, options.devOrigin);
  await mkdir(options.directory, { recursive: true, mode: 0o700 });
  const assetDirectory = join(options.directory, "assets");
  await mkdir(assetDirectory, { recursive: true, mode: 0o700 });
  const lifetime = Scope.makeUnsafe();
  const lifecycle = liveLifecycle(() =>
    Effect.runPromise(Scope.close(lifetime, Exit.void)),
  );
  const { maintenance, close, stop } = lifecycle;
  const activation = makeActivation();
  const runtime = ManagedRuntime.make(
    Layer.merge(
      databaseLayer(join(options.directory, "live.sqlite")),
      activation.layer,
    ),
  );
  // A single startup fiber acquires every service in order. The process scope
  // outlives startup. Only external callbacks re-enter the owning runtime.
  const boot = Effect.gen(function* () {
    let port = options.port;
    yield* initializeLive(options.hostId, dirname(options.directory));
    yield* claimLiveProcess;
    yield* Scope.addFinalizer(lifetime, Effect.sync(closeSystemVault));
    const renderer = options.devOrigin
      ? ""
      : yield* external(() =>
          installedRenderer(
            options.directory,
            options.webRoot
              ? { type: "install", webRoot: options.webRoot }
              : { type: "installed" },
          ),
        );
    const orm = yield* DatabaseConnection;
    yield* interruptCommands(orm, "host");
    const authority = new Map(
      (yield* orm.select().from(livePublications)).map((row) => [
        row.overlayId,
        row.publication,
      ]),
    );
    let publicationEpoch = 0;
    // Preserve typed failures when providers and transports call Promise hooks.
    const runBoundary = async <A, E>(
      effect: Effect.Effect<A, E>,
      options?: { signal: AbortSignal },
    ) => {
      const result = await runtime.runPromise(Effect.exit(effect), options);
      if (Exit.isFailure(result)) throw Cause.squash(result.cause);
      return result.value;
    };
    // Retire long polls before HTTP drains. The journal must still admit
    // observations retained by account workers while those workers close.
    const viewContext = yield* Layer.buildWithScope(viewsLayer, lifetime);
    const remoteContext = yield* Layer.buildWithScope(
      remoteLayer(options, () => port),
      lifetime,
    ).pipe(Effect.provide(viewContext));
    const { remoteOwner, relay } = Context.get(remoteContext, LiveRemote);
    const deviceContext = yield* Layer.build(
      devicesLayer(options, lifecycle, runBoundary),
    ).pipe(Effect.provide(viewContext));
    const {
      obs,
      engine,
      ensureProduction,
      audio,
      communityAssets,
      firstWordsRunId,
      readConditionState,
      observeObs,
    } = Context.get(deviceContext, LiveDevices);
    const coreContext = Context.mergeAll(
      viewContext,
      remoteContext,
      deviceContext,
      yield* Layer.build(
        eventResourcesLayer({
          list: publishedOverlays(orm),
          conditions: readConditionState,
          observe: observeObs,
          session: firstWordsRunId,
          publicationIdentity: () => [publicationEpoch],
        }),
      ),
    );
    const views = Context.get(coreContext, LiveViews);
    const { studio: studioSubscriptions } = views;
    const { health } = views;
    const eventResources = Context.get(coreContext, EventResources);
    const { events } = eventResources;
    const intakeContext = yield* Layer.build(
      liveIntakeLayer({
        directory: options.directory,
        emoteFetcher: options.emoteFetcher,
        reads: { request: options.accountProviders?.request },
        refreshWebhooks: () => void relay.announceWebhooks(),
        clock: options.twitchIntakeClock,
      }).pipe(Layer.provideMerge(Layer.succeedContext(coreContext))),
    );
    const metrics = Context.get(intakeContext, Metrics);
    const { chatAssets, chat, emotes, chatViews } = Context.get(
      intakeContext,
      ChatResources,
    );
    const accountsContext = yield* Layer.build(
      liveAccountsLayer({
        hostId: options.hostId,
        get origin() {
          return `http://127.0.0.1:${port}`;
        },
        vault: options.accountVault,
        api: options.accountProviders,
        runEvents: options.accountEvents,
        run: runBoundary,
        delivery: (provider, healthy) =>
          runtime.runSync(metrics.connection(provider, healthy)),
        maintenance,
      }).pipe(Layer.provide(Layer.succeedContext(intakeContext))),
    );
    const { accounts, userGroups, ingestEvent, accountApi, acceptKick } =
      Context.get(accountsContext, LiveAccounts);
    const userGroupApi = userGroupService(orm, () => accounts);
    const hostContext = yield* Layer.build(
      automationLayer(options, runBoundary, lifecycle, () => port).pipe(
        Layer.provideMerge(broadcastLayer(options)),
        Layer.provideMerge(communityLayer(options, () => port, maintenance)),
        Layer.provideMerge(integrationsLayer(options.hostId)),
        Layer.provideMerge(
          Layer.succeedContext(Context.merge(intakeContext, accountsContext)),
        ),
      ),
    );
    const { automations, streamlabsWheel, midi } = Context.get(
      hostContext,
      LiveAutomation,
    );
    const { communitySettings, plugins, publications } = Context.get(
      hostContext,
      LiveCommunity,
    );
    const integrations = Context.get(hostContext, LiveIntegrations);
    const pluginApi = effectApiRouter(plugins.handlers);
    const chatStreams = yield* chatStreamTransport({
      externalChat: events.externalChat,
      authorize: (token, id) => {
        if (token === options.controlToken) return { admin: true };
        const publication = id ? authority.get(id) : undefined;
        if (!publication || publication.token !== token)
          throw new RequestError("Chat authentication required", 401);
        return { admin: false, overlay: publication.overlay };
      },
      chat,
      providerEmotes: emotes,
      chatViews,
      accounts: () => accounts.snapshot(),
    });
    const developerContext = yield* Layer.buildWithScope(
      developerLayer(runBoundary, maintenance).pipe(
        Layer.provide(Layer.succeedContext(hostContext)),
      ),
      lifetime,
    );
    const playbackContext = yield* Layer.build(
      playbackLayer(publications),
    ).pipe(Effect.provide(coreContext));
    const playback = Context.get(playbackContext, Playback);
    const routes = yield* Layer.build(
      executionLayer(options.hostId, () => port).pipe(
        Layer.provideMerge(controlLayer(options, runBoundary, maintenance)),
        Layer.provide(
          Layer.succeedContext(
            Context.mergeAll(hostContext, playbackContext, developerContext),
          ),
        ),
      ),
    );
    const { broadcast, descriptor, control, stopBroadcast, releaseBroadcast } =
      Context.get(routes, LiveControl);
    const dispatchControl: LiveHttpServices["dispatchControl"] = (
      path,
      input,
      token,
      remote,
      signal,
    ) =>
      runBoundary(
        control(path, input, token, remote),
        signal ? { signal } : undefined,
      );
    const { executionApi, obsApi, outputChanges, updateNative } = Context.get(
      routes,
      LiveExecution,
    );
    const output = yield* makeOutput(publications, plugins).pipe(
      Effect.provide(playbackContext),
      Effect.provide(intakeContext),
    );
    const read = async (
      path: LiveReadPath,
      raw: unknown,
      token: string,
      signal: AbortSignal,
      owner?: object,
    ) => {
      if (path === "/api/host/descriptor") return descriptor;
      if (isMonitorRead(path)) {
        authorizeLiveAdmin(token, options.controlToken);
        return runBoundary(executionApi.request(path, raw), { signal });
      }
      if (path !== "/api/overlay/sync")
        throw new RequestError("Live output operation unavailable", 404);
      const input = decodeInput(path, raw);
      const { authorize, snapshot } = output(input.overlayId, token);
      const initial = await runBoundary(authorize, { signal });
      // A one-shot HTTP read has no socket to correlate with a heartbeat.
      const browser = input.browser ? owner : undefined;
      const result = await views.pollOutput(
        input.overlayId,
        token,
        (signal, observeChat) => runBoundary(snapshot(observeChat), { signal }),
        input.cursor,
        input.waitMs,
        signal,
        !!browser,
      );
      const current = await runBoundary(authorize, { signal });
      if (!browser || signal.aborted) return result;
      // A publication can change between projecting a response and rechecking
      // its token. Only credit a crossing poll if it carries the new version.
      const matches =
        result.patch.version === undefined
          ? initial.generation === current.generation
          : result.patch.version === current.publication.version;
      if (!matches)
        return { ...result, patch: { ...result.patch, browserTest: null } };
      return views.browser.deliver(
        browser,
        input.overlayId,
        current.generation,
        result,
      );
    };
    const studioSnapshot = (overlayId?: string, signal?: AbortSignal) =>
      runtime.runPromise(
        workflow(
          Effect.gen(function* () {
            const rows = yield* orm.select().from(livePublications);
            const selected = rows.find((row) => row.overlayId === overlayId);
            const alertPlayback = yield* playback.snapshot(overlayId);
            const remoteEntitled = entitled(remoteOwner);
            const readings = yield* metrics.snapshot;
            return {
              hostId: options.hostId,
              hostName: remoteOwner.state.hostName,
              pluginRevision: views.pluginRevision,
              publication: selected?.publication
                ? {
                    overlay: selected.publication.overlay,
                    revision: selected.publication.revision,
                    version: selected.publication.version,
                    generation: selected.generation,
                  }
                : null,
              outputs: rows.flatMap((row) => {
                if (!row.publication) return [];
                const { overlay, revision, version } = row.publication;
                return [
                  {
                    id: row.overlayId,
                    name: overlay.name,
                    revision,
                    version,
                    generation: row.generation,
                    publishedAlerts: overlay.layers
                      .filter(
                        (layer) =>
                          layer.kind === "alert" &&
                          layerVisible(overlay, layer),
                      )
                      .map((layer) => ({
                        ...layer.alert,
                        event: layer.alert?.event ?? "all",
                        layerId: layer.id,
                        layerName: layer.name,
                      })),
                  },
                ];
              }),
              widgetControls: yield* widgetControls(orm, rows),
              activity: events.recent,

              metrics: readings,
              accounts: accounts.snapshot(),
              twitchBot: accounts.botSnapshot(),
              kickBot: accounts.kickBotSnapshot(),
              youtubeBot: accounts.youtubeBotSnapshot(),
              alertPlayback: {
                ...alertPlayback,
                ...(overlayId
                  ? {
                      rendererHealth: health.snapshot(
                        overlayId,
                        alertPlayback.active,
                      ),
                    }
                  : {}),
              },
              obs: obs.state,
              multistream: broadcast.snapshot(),
              broadcastRecovery: broadcast.recovery,
              broadcastProcessLost: broadcast.processLost,
              devices: yield* orm
                .select({
                  id: devices.id,
                  name: devices.name,
                  createdAt: devices.created,
                })
                .from(devices),
              remote: {
                enabled: remoteOwner.state.remoteEnabled,
                entitled: remoteEntitled,
                mode:
                  process.env.STREAM3_DEMO_BILLING === "1"
                    ? "test"
                    : remoteEntitled
                      ? "licensed"
                      : "disabled",
                ...relay.status(),
              },
            } satisfies LiveState;
          }),
        ),
        { signal },
      );
    const activatePublication = (input: PublicationActivation) =>
      runtime.runPromise(
        outputChanges(
          publications.activate(
            input,
            (beforeMutation, overlay) =>
              external(ensureProduction).pipe(
                Effect.andThen(
                  external(() =>
                    obs.publishSources(overlay, options.hostId, () =>
                      runtime.runPromise(beforeMutation),
                    ),
                  ),
                ),
                Effect.mapError(
                  (error) =>
                    new RequestError(
                      `Source layout was not confirmed: ${error.message}`,
                      409,
                    ),
                ),
              ),
            {
              references: obsApi["/api/obs/overlay-references"]({
                overlayId: input.overlayId,
              }),
              project: () => {
                publicationEpoch++;
                if (input.publication)
                  authority.set(input.overlayId, input.publication);
                else authority.delete(input.overlayId);
              },
              notify: () => {
                plugins.unpublish(input.overlayId);
                playback.signal();
                views.publication(input.overlayId);
                chatStreams.refresh();
              },
            },
          ),
        ),
      );
    const pluginComponents = async () => {
      const active = await runtime.runPromise(publications.list());
      const installed = await runtime.runPromise(
        orm.select().from(communityPlugins),
      );
      const components = active.flatMap((overlay) =>
        overlay.layers.flatMap(
          (layer) =>
            layer.plugin?.manifest.components.filter(
              (component) => component.id === layer.plugin?.componentId,
            ) ?? [],
        ),
      );
      components.push(
        ...installed.flatMap((row) => row.json?.manifest.components ?? []),
      );
      return components;
    };
    const server = createLiveHttpServer(
      {
        controlToken: options.controlToken,
        devOrigin: options.devOrigin,
        hostId: options.hostId,
        onShutdown: options.onShutdown,
        renderer,
        assetDirectory,
      },
      {
        lifecycle: {
          port: () => port,
          closing: lifecycle.closing,
          maintenance,
          stop,
          close,
        },
        runtime,
        studioSnapshot,
        studioSubscriptions,
        streamlabsWheel,
        plugins,
        accounts,
        publications,
        activatePublication,
        player: (report, token) =>
          runtime.runPromise(
            outputChanges(
              workflow(
                Effect.gen(function* () {
                  const row = yield* publications.current(report.overlayId);
                  const active = row?.publication;
                  if (
                    !active ||
                    active.token !== token ||
                    active.version !== report.version ||
                    active.revision !== report.revision
                  )
                    throw new RequestError(
                      "Player publication unavailable",
                      401,
                    );
                  return yield* plugins.playerReport(
                    report,
                    active.overlay,
                    row.generation,
                  );
                }),
              ),
            ),
          ),
        pluginComponents,
        communityImage: communitySettings.image,
        communityAsset: async (hash, internal) => {
          if (!internal) {
            const active = await runtime.runPromise(publications.list());
            if (
              !active.some((overlay) =>
                overlay.layers.some((layer) =>
                  layer.plugin?.manifest.components.some(
                    (component) =>
                      component.id === layer.plugin?.componentId &&
                      component.html !== undefined &&
                      component.assets?.some((asset) => asset.hash === hash),
                  ),
                ),
              )
            )
              throw new RequestError("Community asset is not published", 404);
          }
          return runtime.runPromise(communityAssets.read(hash));
        },
        designAsset: async (id) =>
          (
            await runtime.runPromise(
              orm.select().from(liveAssets).where(eq(liveAssets.id, id)).get(),
            )
          )?.metadata,
        dispatchControl,
        executionApi,
        pluginApi,
        accountApi,
        userGroupApi,
        audienceApi: audienceService(
          orm,
          () => options.isolated?.settingAccounts ?? accounts.snapshot(),
        ),
        integrations,
        broadcast,
        chatAssets,
        ingestEvent,
        metrics,
        outputChanges,
        read,
        descriptor,
      },
    );
    port = yield* bindLiveServer(server, port);
    if (options.nativeHelper)
      yield* superviseLiveHelper({
        ...options.nativeHelper,
        directory: join(options.directory, "helper-profile"),
        connection: {
          url: `http://127.0.0.1:${port}`,
          token: options.controlToken,
        },
        disconnected: audio.disconnected,
        midi: (status) => {
          midi.update(status);
        },
        status: (state) => {
          updateNative(state);
        },
      }).pipe(Scope.provide(lifetime));
    const transport = liveTransport({
      maintenance,
      authorizeWebhook: (id, authorization) =>
        runtime.runPromise(plugins.authorizeSocket(id, authorization)),
      webhook: (id, body, authorization) =>
        runtime.runPromise(plugins.accept(id, body, authorization)),
      devOrigin: options.devOrigin,
      server,
      port: () => port,
      read,
      health: {
        report: (owner, report, token) => {
          if (
            !authority.get(report.overlayId) ||
            authority.get(report.overlayId)?.token !== token
          ) {
            health.remove(owner);
            throw new RequestError("Output unavailable", 401);
          }
          health.report(owner, report);
        },
        remove: health.remove,
      },
      chat: chatStreams,
    });
    yield* Scope.addFinalizer(
      lifetime,
      Effect.sync(() => transport.close()),
    );
    if (options.isolated || (options.devOrigin && options.devAutomation)) {
      const simulation = {
        runtime,
        orm,
        events,
        handlers: automations.handlers,
        metrics: metrics.snapshot,
        maintenance,
      };
      if (options.isolated)
        options.isolated.ready(
          simulation,
          `http://127.0.0.1:${port}`,
          userGroups,
          chat,
        );
      else if (options.devAutomation) {
        const start = options.devAutomation;
        yield* Effect.acquireDisposable(external(() => start(simulation))).pipe(
          Scope.provide(lifetime),
        );
      }
    }
    // The final fallible startup step commits the start event. No consumer
    // may claim it (or a backlog from a previous host) until activation.
    yield* automations.hostStarted;
    // A failed boot must leave an adopted show alone. Only an activated host
    // owns normal media disposal. An acknowledged stop already released it.
    yield* Effect.addFinalizer(() => releaseBroadcast.pipe(Effect.orDie));
    lifecycle.ready((request) => runtime.runPromise(stopBroadcast(request)));
    yield* activation.activate;
    if (!options.isolated)
      communitySettings.startHue((input, allows) =>
        runtime.runPromise(automations.ingest(input, allows)),
      );
    relay.start({
      registrations: () => runtime.runPromise(plugins.relayRegistrations),
      acceptWebhook: (id, revision, event) =>
        runtime.runPromise(
          plugins.acceptRelay(id, revision, event).pipe(Effect.asVoid),
        ),
      acceptKick: (event, reconcileOnly) =>
        runBoundary(acceptKick(event, reconcileOnly)),
      request: (path, input, token, signal) =>
        dispatchControl(path, input, token, true, signal),
      connected: (value) => accounts.relayStatus(value),
    });
    return {
      url: `http://127.0.0.1:${port}`,
      sharedMaintenance: {
        restartBlockedReason: () =>
          broadcastRetirementBlockedReason(
            obs.state,
            Boolean(
              broadcast.recovery ||
              broadcast.snapshot().session.state !== "idle",
            ),
            engine.requiresObservation,
          ),
        stopWhenIdle: () => stop({ intent: "maintenance" }),
      },
      close,
      [Symbol.asyncDispose]: close,
    };
  });
  const start = Effect.gen(function* () {
    yield* Effect.acquireDisposable(
      Effect.sync(() => installationLease(options.directory, "owner")),
    );
    yield* Effect.addFinalizer(() => runtime.disposeEffect);
    const context = yield* runtime.contextEffect;
    // Ingress belongs to the parent and retires first. The child drains HTTP,
    // producers and their journal in reverse acquisition order, with SQL and
    // the process lease still available to every finalizer.
    const services = yield* Scope.fork(lifetime);
    return yield* boot.pipe(Effect.provide(context), Scope.provide(services));
  });
  try {
    return await Effect.runPromise(Scope.provide(start, lifetime));
  } catch (error) {
    try {
      await close();
    } catch (cleanup) {
      throw new AggregateError(
        [error, cleanup],
        "Live startup and cleanup failed",
      );
    }
    throw error;
  }
}
