import { decodeOutput } from "@stream3/contracts";
import { LiveDeveloper } from "./developer.ts";
import { LiveAccounts } from "./accounts.ts";
import { LiveViews } from "./views.ts";
import { EventResources } from "@stream3/live/event-resources";
import { FeedDemand, TwitchIntake, makeObsIntake } from "./event-services.ts";
import { Playback } from "./playback.ts";
import { commandWidget } from "@stream3/live/overlay-widgets";
import { automationEventInterests } from "@stream3/live/automation/event-demand";
import { automationCatalog } from "@stream3/live/automation/catalog";
import { automationDeploymentHandlers } from "./automation-deployment.ts";
import { midiHandlers } from "@stream3/live/automation/midi";
import { obsHandlers } from "@stream3/live/obs/api";
import { serialWorkflow } from "@stream3/live/operations";
import { effectApiRouter, type RouteHandlers } from "@stream3/live/api-router";
import { workflow, external, type WorkflowError } from "@stream3/workflows";
import * as Context from "effect/Context";
import * as Layer from "effect/Layer";
import type { MetricsError } from "@stream3/live/metrics/errors";
import { metricHandlers } from "@stream3/live/metrics/api";
import { Metrics } from "@stream3/live/metrics/service";
import * as Effect from "effect/Effect";
import { RequestError } from "@stream3/workflows/errors";
import { LiveDevices } from "./devices.ts";
import { LiveCommunity } from "./community.ts";
import { LiveAutomation } from "./automations.ts";
import { LiveRemote } from "./remote.ts";
import { LiveControl } from "./control.ts";

const makeLiveExecution = Effect.fn(function* (
  hostId: string,
  getPort: () => number,
) {
  const { orm, events } = yield* EventResources;
  const {
    obs,
    obsConnections,
    obsRequestSecrets,
    engine,
    audio,
    communityAssets,
  } = yield* LiveDevices;
  const { accounts } = yield* LiveAccounts;
  const { communitySettings, publications, plugins } = yield* LiveCommunity;
  const {
    automations,
    communityExtensions,
    upcomingAds,
    midiOutput,
    midi,
    executeCommand,
  } = yield* LiveAutomation;
  const { controls, broadcast } = yield* LiveControl;
  const { remote, remoteOwner, relay } = yield* LiveRemote;
  const views = yield* LiveViews;
  const playback = yield* Playback;
  const developer = yield* LiveDeveloper;
  const metrics = yield* Metrics;
  const demand = yield* FeedDemand;
  const twitchIntake = yield* TwitchIntake;
  const obsIntake = yield* makeObsIntake(
    obs,
    obsConnections,
    engine.ensureProduction,
  );
  let nativeStatus = { connected: false, errors: [] as string[] };

  const outputChanges = serialWorkflow();
  const obsApi = obsHandlers(
    obs,
    engine,
    hostId,
    (id) =>
      workflow(
        Effect.gen(function* () {
          const current = id ? yield* publications.current(id) : undefined;
          if (!current?.publication)
            return yield* Effect.fail(
              new RequestError("Published overlay not found", 404),
            );
          return {
            url: `http://127.0.0.1:${getPort()}/overlay?overlay=${encodeURIComponent(id!)}&host=${encodeURIComponent(hostId)}#${current.publication.token}`,
            overlay: current.publication.overlay,
          };
        }),
      ),
    obsRequestSecrets,
  );
  const executionApi = effectApiRouter<WorkflowError | MetricsError>({
    "/api/community-runtime/configure": (input) =>
      (input.preflight
        ? Effect.void
        : plugins.finishRetirements(input.appId)
      ).pipe(
        Effect.andThen(() => communitySettings.configure(input)),
        Effect.as({ ok: true as const }),
      ),
    ...communityAssets.handlers,
    ...communityExtensions.handlers,
    "/api/community-settings/images":
      communitySettings.handlers["/api/community-settings/images"],
    "/api/community-settings/read":
      communitySettings.handlers["/api/community-settings/read"],
    "/api/community-settings/hue":
      communitySettings.handlers["/api/community-settings/hue"],
    "/api/community-settings/hue-discover":
      communitySettings.handlers["/api/community-settings/hue-discover"],
    "/api/community-settings/hue-connect":
      communitySettings.handlers["/api/community-settings/hue-connect"],
    "/api/community-settings/probe":
      communitySettings.handlers["/api/community-settings/probe"],
    "/api/community-settings/save": (input) =>
      communitySettings.handlers["/api/community-settings/save"](input).pipe(
        Effect.tap(() => Effect.sync(views.plugins)),
      ),
    "/api/community-settings/remove": (input) =>
      plugins.finishRetirements(input.appId).pipe(
        Effect.andThen(() =>
          communitySettings.handlers["/api/community-settings/remove"](input),
        ),
        Effect.tap(() => automations.coreDesktop.retireSockets),
      ),
    "/api/overlay/browser-status": ({ overlayId }) =>
      publications.current(overlayId).pipe(
        Effect.map((row) => ({
          version: row?.publication?.version ?? 0,
          observers: row?.publication
            ? views.health.browserReaders(overlayId, row.generation).length
            : 0,
        })),
      ),
    "/api/overlay/browser-test": ({ overlayId, version }) =>
      outputChanges(
        Effect.gen(function* () {
          const row = yield* publications.current(overlayId);
          if (row?.publication?.version !== version)
            return yield* Effect.fail(
              new RequestError(
                "The published overlay changed. Review the current version and try again.",
                409,
              ),
            );
          return yield* views.browser.start(overlayId, row.generation);
        }),
      ),
    "/api/live/widget": (input) =>
      commandWidget(orm, publications.current, input, views.widgets),
    "/api/live/alerts": (input) =>
      workflow(
        Effect.gen(function* () {
          const result = yield* playback.execute(
            input,
            yield* metrics.snapshot,
          );
          views.playback();
          return result;
        }),
      ),
    ...metricHandlers(metrics, accounts),
    "/api/settings": (input) =>
      workflow(
        Effect.gen(function* () {
          const before = remoteOwner.state.hostName;
          yield* remoteOwner.configure(input);
          if (before !== remoteOwner.state.hostName) views.host();
          return { ok: true as const };
        }),
      ),
    "/api/automations/catalog": (input) =>
      workflow(
        Effect.gen(function* () {
          return automationCatalog(
            yield* metrics.snapshot,
            yield* publications.list(),
            yield* external(() =>
              (input.connectionId === undefined
                ? obs
                : obsConnections.resolve(input.connectionId)
              ).automationCatalog(input),
            ),
          );
        }),
      ),
    ...automationDeploymentHandlers(
      orm,
      (definitions, generation) => {
        demand.replace(
          "automations",
          automationEventInterests(definitions),
          generation,
        );
        upcomingAds.invalidateDemand();
        views.host();
      },
      communitySettings.assertReady,
      automations.coreDesktop.retireSockets,
    ),
    "/api/controls/native-status": () => Effect.sync(() => nativeStatus),
    ...controls.handlers,
    ...developer,
    ...midiHandlers(orm, midi.read, automations.invokeInTransaction),
    ...midiOutput.handlers,
    ...automations.coreDesktop.handlers,
    ...broadcast.handlers,
    ...remote.handlers,
    ...audio.handlers,
    ...automations.handlers,
    "/api/integrations/elgato": () => automations.elgato.settings,
    "/api/integrations/elgato/configure": automations.elgato.configure,
    ...obsApi,
    "/api/obs/connections": () => Effect.sync(() => obsConnections.settings()),
    "/api/obs/connections/show": ({ id, expected }) =>
      external(async () => {
        await obsConnections.selectShow(id, expected);
        return obsConnections.settings();
      }),
    "/api/obs/connections/add": (input) =>
      external(async () => {
        await obsConnections.add(
          { name: input.name, address: input.address },
          input.password ?? "",
        );
        return obsConnections.settings();
      }),
    "/api/obs/connections/connect": (input) =>
      external(async () => {
        await obsConnections.connect(input.id, input.password);
        return obsConnections.settings();
      }),
    "/api/obs/connections/remove": (input) =>
      external(async () => {
        await obsConnections.remove(input.id);
        return obsConnections.settings();
      }),
    "/api/automations/first-words/history": () =>
      events.firstWordsHistory(
        (provider, accountId) =>
          accounts.firstWordsConnected(provider, accountId),
        accounts
          .snapshot()
          .flatMap((account) =>
            account.accountId &&
            accounts.firstWordsConnected(account.provider, account.accountId)
              ? [{ provider: account.provider, accountId: account.accountId }]
              : [],
          ),
      ),
    "/api/automations/first-words/rule": (request) =>
      workflow(
        Effect.gen(function* () {
          const owner = accounts.captureFirstWords(request.provider);
          if (owner.accountId !== request.accountId)
            throw new RequestError(
              "The connected account changed. Refresh history before changing its reset rule.",
              409,
            );
          return yield* events.configureFirstWordsRule(
            request,
            owner.isCurrent,
          );
        }),
      ),
    "/api/automations/first-words/reset": ({
      provider,
      accountId,
      expectedEpoch,
    }) =>
      workflow(
        Effect.gen(function* () {
          const owner = accounts.captureFirstWords(provider);
          if (owner.accountId !== accountId)
            throw new RequestError(
              "The connected account changed. Refresh history before resetting it.",
              409,
            );
          return yield* events.resetFirstWords(
            {
              kind: "first-words-reset",
              provider,
              account_id: accountId,
              expected_epoch: expectedEpoch,
              issued_at: Date.now(),
            },
            owner.isCurrent,
          );
        }),
      ),
    "/api/automations/first-words/forget": (identity) =>
      events.forgetFirstWords(
        identity,
        () =>
          !accounts.firstWordsConnected(identity.provider, identity.accountId),
      ),
    "/api/accounts/kick/moderation-inbox": () =>
      external((signal) => relay.kickStatus(signal)),
    "/api/accounts/kick/moderation-inbox/retry": (identity) =>
      external(async (signal) => {
        const result = await relay.recoverKick(identity, "retry", signal);
        return { ...result, outcome: "accepted" as const };
      }),
    "/api/accounts/kick/moderation-inbox/discard": (identity) =>
      external((signal) => relay.recoverKick(identity, "discard", signal)),
    "/api/accounts/twitch/upcoming-ads": () =>
      Effect.sync(upcomingAds.snapshot),
    "/api/accounts/twitch/operational-intake": () =>
      Effect.sync(twitchIntake.snapshot),
    "/api/accounts/twitch/operational-intake/resume": ({ gapId }) =>
      twitchIntake.resume(gapId),
    "/api/obs/media": (command) =>
      executeCommand(
        command,
        (operation) =>
          external(async (signal) => {
            await engine.ensureProduction();
            signal.throwIfAborted();
            await obs.automationCommand(operation, signal);
            await obs.refresh();
            return { ok: true as const };
          }),
        (result) => decodeOutput("/api/obs/media", result),
      ).pipe(Effect.map((receipt) => receipt.result)),
    "/api/obs/automation-intake": () => Effect.sync(obsIntake.snapshot),
    "/api/obs/automation-intake/resume": ({ gapId }) => obsIntake.resume(gapId),
    "/api/obs/install": (input) =>
      outputChanges(obsApi["/api/obs/install"](input)),
  } satisfies RouteHandlers<
    "execution" | "audioArchive",
    WorkflowError | MetricsError
  >);
  return {
    executionApi,
    obsApi,
    outputChanges,
    updateNative: (state: typeof nativeStatus) => {
      nativeStatus = state;
    },
  };
});
export const LiveExecution = Context.Service<
  Effect.Success<ReturnType<typeof makeLiveExecution>>
>("stream3/LiveExecution");
export const executionLayer = (...args: Parameters<typeof makeLiveExecution>) =>
  Layer.effect(LiveExecution, makeLiveExecution(...args));
