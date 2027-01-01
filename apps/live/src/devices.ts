import { ObsConnections } from "@stream3/live/obs/connections";
import { systemObsVault } from "@stream3/live/obs/vault";
import { obsStudioConnections, automationShowSource } from "./persistence.ts";
import type { ShowObservation } from "./show.ts";
import { forkLiveStartup, forkLiveConsumer } from "@stream3/live/activation";
import type { liveLifecycle } from "./lifecycle.ts";
import { LiveViews } from "./views.ts";
import { makeCommunityAssets } from "@stream3/live/community/assets";
import {
  ObsController,
  type ObsConditionTransition,
} from "@stream3/live/obs/controller";
import { RequestError } from "@stream3/workflows/errors";
import { systemObsRequestSecrets } from "@stream3/live/obs/request-secrets";
import {
  automationDefinitions,
  automationEventIntents,
} from "@stream3/live/event-schema";
import { automationRuns } from "@stream3/live/automation/schema";
import { makeAutomationAudio } from "@stream3/live/automation/audio";
import { workflow, external } from "@stream3/workflows";
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Layer from "effect/Layer";
import * as Effect from "effect/Effect";
import { randomUUID } from "node:crypto";
import { DatabaseConnection } from "@stream3/workflows/database";
import {
  automationObsConditionFields,
  automationObsConditionKey,
  type AutomationRuntimeFields,
  referencesSound,
} from "@stream3/contracts";
import type { LiveOptions, RunBoundary } from "./options.ts";

/** Coalesce initial activation, manual retry and recovery after an engine exit.
 * A disconnected session must be rediscovered. Never replay previous writes. */
function productionConnection(
  obs: ObsController,
  host: LiveOptions["engine"],
  maintenance: () => boolean,
  running: boolean,
) {
  const lifetime = new AbortController();
  const demand = Deferred.makeUnsafe<void>();
  let active = running;
  let pending: Promise<void> | undefined;
  let retiring = false;
  const available = () =>
    !lifetime.signal.aborted && !maintenance() && !retiring;
  const open = async () => {
    if (!host) throw new RequestError("Production engine unavailable.", 503);
    try {
      const endpoint = await host.ensure(lifetime.signal);
      if (!available()) throw new RequestError("Live is shutting down.", 503);
      await obs.connect(endpoint.address, endpoint.password);
    } catch (error) {
      const failure =
        error instanceof RequestError
          ? error
          : new RequestError(
              "Reconnect the production engine in Capture & devices. If startup fails again, check the engine log.",
              503,
            );
      if (available()) obs.failedStartup(failure.message);
      throw failure;
    }
  };
  const reconnect = (refresh = true) => {
    if (!available())
      return Promise.reject(new RequestError("Live is shutting down.", 503));
    if (pending) return pending;
    if (obs.state.connected) return refresh ? obs.refresh() : Promise.resolve();
    pending = open().finally(() => {
      pending = undefined;
    });
    if (!active && host) {
      active = true;
      Deferred.doneUnsafe(demand, Effect.void);
    }
    return pending;
  };
  return {
    reconnect,
    ensureProduction: () => (host ? reconnect(false) : Promise.resolve()),
    get requiresObservation() {
      // A failed owner probe cannot establish that no output is running.
      return active || Boolean(host && obs.state.error);
    },
    get connecting() {
      return !!pending;
    },
    watch: Effect.gen(function* () {
      // An existing owner may still be on air. Otherwise wait for an explicit
      // production request before starting the engine or scheduling retries.
      const recover = Effect.promise(() =>
        available() && !obs.state.connected
          ? reconnect(false).catch(() => {})
          : Promise.resolve(),
      );
      if (running) yield* recover;
      else yield* Deferred.await(demand);
      while (true) {
        yield* Effect.sleep("5 seconds");
        yield* recover;
      }
    }),
    retire: external(async () => {
      // Only a confirmed worker stop grants retirement. A retry after a lost
      // retirement response must never launch a replacement engine.
      retiring = true;
      await host?.retire();
    }),
    close: Effect.promise(async () => {
      lifetime.abort();
      await obs.close();
    }),
  };
}

const makeLiveDevices = Effect.fn(function* (
  options: Pick<
    LiveOptions,
    | "hostId"
    | "directory"
    | "engine"
    | "obsConnectionVault"
    | "obsRequestSecrets"
    | "isolated"
  >,
  {
    maintenance,
    closing,
  }: Pick<ReturnType<typeof liveLifecycle>, "maintenance" | "closing">,
  run: RunBoundary,
) {
  const orm = yield* DatabaseConnection;
  const views = yield* LiveViews;
  const firstWordsRunId = randomUUID();
  const obsRequestSecrets =
    options.obsRequestSecrets ?? systemObsRequestSecrets(options.hostId);
  const obs = new ObsController(views.host, (name) =>
    obsRequestSecrets.read(name),
  );
  const host = options.engine;
  const running = host
    ? yield* external(() => host.running()).pipe(
        Effect.catch(() =>
          Effect.sync(() => {
            obs.failedStartup(
              "Could not check the production engine. Retry the connection.",
            );
            return false;
          }),
        ),
      )
    : false;
  const engine = productionConnection(obs, host, maintenance, running);
  yield* Effect.addFinalizer(() => engine.close);
  const selected = yield* orm.select().from(automationShowSource).get();
  const obsConnections = new ObsConnections({
    showSource: {
      initial: selected?.connectionId,
      save: (id) =>
        id === null
          ? run(orm.delete(automationShowSource).pipe(Effect.asVoid))
          : run(
              orm
                .insert(automationShowSource)
                .values({ id: 1, connectionId: id })
                .onConflictDoUpdate({
                  target: automationShowSource.id,
                  set: { connectionId: id },
                })
                .pipe(Effect.asVoid),
            ),
    },
    maintenance,
    changed: views.host,
    load: () => run(orm.select().from(obsStudioConnections)),
    save: (definitions) =>
      run(
        orm.transaction(() =>
          Effect.gen(function* () {
            yield* orm.delete(obsStudioConnections);
            if (definitions.length)
              yield* orm.insert(obsStudioConnections).values([...definitions]);
          }),
        ),
      ),
    vault: (id) =>
      options.obsConnectionVault?.(id) ?? systemObsVault(options.hostId, id),
    readRequestSecret: (name) => obsRequestSecrets.read(name),
  });
  yield* Effect.addFinalizer(() =>
    Effect.promise(() => obsConnections.close()),
  );
  yield* external(() => obsConnections.initialize());
  yield* external(() => obsConnections.restore(() => !closing())).pipe(
    forkLiveStartup("OBS Studio connection restoration"),
  );
  // The journal is created before the broadcast worker connects. Treat that
  // interval as unknown so a host restart cannot clear a continuing show.
  let managed: () => ShowObservation | undefined = () => ({});
  const observeObs = () =>
    options.isolated?.onAir === true
      ? { live: true, sessionId: firstWordsRunId }
      : (obsConnections.observeShow() ?? managed() ?? obs.broadcastObservation);
  const readConditionState = (transition?: ObsConditionTransition) => {
    const fields: Record<string, AutomationRuntimeFields[string]> = {
      ...automationObsConditionFields(obs.state),
    };
    for (const { id } of obsConnections.snapshot()) {
      const readings = automationObsConditionFields(
        obsConnections.resolve(id).state,
      );
      for (const [key, value] of Object.entries(readings))
        fields[automationObsConditionKey(key, id)] = value;
    }
    // A native primary event cannot describe the other managed routes.
    // Named guards always describe their own target, even if the selected
    // source for chat and timers is different.
    const show = managed();
    if (show) {
      if (show.live === undefined) delete fields["obs.streaming"];
      else fields["obs.streaming"] = show.live;
      if (show.durationMs === undefined)
        delete fields["obs.stream_duration_ms"];
      else fields["obs.stream_duration_ms"] = show.durationMs;
    }
    // The target may have advanced again while this observation was queued.
    if (transition) {
      const { connectionId } = transition;
      for (const [key, value] of Object.entries(transition.fields))
        fields[
          connectionId === "native"
            ? key
            : automationObsConditionKey(key, connectionId)
        ] = value;
    }
    return fields;
  };
  obs.configureOverlaySources(options.hostId);
  const audio = yield* makeAutomationAudio({
    orm,
    directory: options.directory,
    canDelete: (id) =>
      workflow(
        Effect.gen(function* () {
          const definitions = yield* orm.select().from(automationDefinitions);
          const intents = yield* orm.select().from(automationEventIntents);
          const runs = yield* orm
            .select({ json: automationRuns.json })
            .from(automationRuns);
          return !referencesSound([definitions, intents, runs], id);
        }),
      ),
  });
  if (options.engine)
    yield* engine.watch.pipe(forkLiveConsumer("Production engine connection"));
  const communityAssets = yield* makeCommunityAssets(
    orm,
    options.directory,
    (name, data) => audio.handlers["/api/audio/upload"]({ name, data }),
  );
  return {
    obs,
    obsConnections,
    engine,
    ensureProduction: engine.ensureProduction,
    obsRequestSecrets,
    audio,
    communityAssets,
    firstWordsRunId,
    observeObs,
    attachBroadcast: (read: typeof managed) => {
      managed = read;
    },
    readConditionState,
  };
});
export const LiveDevices = Context.Service<
  Effect.Success<ReturnType<typeof makeLiveDevices>>
>("stream3/LiveDevices");
export const devicesLayer = (...args: Parameters<typeof makeLiveDevices>) =>
  Layer.effect(LiveDevices, makeLiveDevices(...args));
