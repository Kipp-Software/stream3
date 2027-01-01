import { productionAccessId, usesProductionCapture } from "@stream3/contracts";
import { LiveAccounts } from "./accounts.ts";
import { LiveViews } from "./views.ts";
import { EventResources } from "@stream3/live/event-resources";
import { ChatResources } from "@stream3/live/chat/resources";
import { assertCommunityRuntimeIdle } from "./community-runtime.ts";
import { makeCommunitySettings } from "@stream3/live/community/settings";
import { LiveRemote } from "./remote.ts";
import {
  componentPlayers,
  makePlugins,
  type PresentationChallenge,
} from "@stream3/live/plugins/service";
import { type Workflow } from "@stream3/workflows";
import * as Context from "effect/Context";
import * as Layer from "effect/Layer";
import { Metrics } from "@stream3/live/metrics/service";
import * as Effect from "effect/Effect";
import { makePublications } from "./publications.ts";
import type { LiveOptions } from "./options.ts";
import { LiveDevices } from "./devices.ts";
import { LiveIntegrations } from "./event-services.ts";
import { readGlobalValue } from "@stream3/live/automation/values";

const makeLiveCommunity = Effect.fn(function* (
  options: Pick<
    LiveOptions,
    | "hostId"
    | "directory"
    | "isolated"
    | "pluginWebhookVault"
    | "pluginReadPoll"
  >,
  getPort: () => number,
  maintenance: () => boolean,
) {
  const { orm, events } = yield* EventResources;
  const { accounts, accountApi } = yield* LiveAccounts;
  const { audio, communityAssets, obs, obsConnections } = yield* LiveDevices;
  const integrations = yield* LiveIntegrations;
  const { pluginWindow } = yield* ChatResources;
  const views = yield* LiveViews;
  const { relay } = yield* LiveRemote;
  const metrics = yield* Metrics;
  const players = componentPlayers();
  const readGlobal = readGlobalValue(orm);
  const communitySettings = yield* makeCommunitySettings(
    orm,
    options.hostId,
    () => options.isolated?.settingAccounts ?? accounts.snapshot(),
    (actions, plugins) => assertCommunityRuntimeIdle(orm, actions, plugins),
    options.pluginWebhookVault,
    options.isolated?.request,
    options.isolated?.settingConnections ??
      ((fields, media) =>
        Effect.gen(function* () {
          const requested = new Set(
            fields.flatMap((field) =>
              field.type === "connection" ? [field.provider] : [],
            ),
          );
          const scenes = fields.some((field) => field.type === "scene");
          const external = fields.some(
            (field) =>
              field.type === "connection" &&
              field.provider === "obs" &&
              !usesProductionCapture(media, field.key),
          );
          // Simple operation grants can target a sleeping engine. Listing
          // targets must never open capture to enumerate scenes or sources.
          const needsCapture =
            scenes || media?.some((item) => item.source === "obs");
          const connections = requested.has("discord")
            ? (yield* integrations.list).connections
            : [];
          const outputs = requested.has("audio")
            ? (yield* audio.handlers["/api/audio/outputs"]()).devices
            : [];
          return [
            ...(requested.has("obs") && (!needsCapture || obs.state.connected)
              ? [
                  {
                    id: productionAccessId,
                    name: "stream3 (built-in)",
                    provider: "obs" as const,
                    ...(scenes ? { scenes: obs.state.scenes } : {}),
                  },
                ]
              : []),
            ...(external
              ? obsConnections
                  .snapshot()
                  .filter(({ connected }) => connected)
                  .map(({ id, name }) => ({
                    id,
                    name: "OBS Studio · " + name,
                    provider: "obs" as const,
                    ...(scenes
                      ? { scenes: obsConnections.resolve(id).state.scenes }
                      : {}),
                  }))
              : []),
            ...connections
              .filter(
                (item) =>
                  item.provider === "discord" && item.enabled && item.hasToken,
              )
              .map(({ id, name, revision }) => ({
                id,
                name,
                revision,
                provider: "discord" as const,
              })),
            ...(requested.has("audio")
              ? [
                  {
                    provider: "audio" as const,
                    id: "system-default",
                    name: "System default",
                  },
                ]
              : []),
            ...outputs
              .filter((item) => item.id && item.id !== "system-default")
              .map(({ id, name }) => ({
                id,
                name,
                provider: "audio" as const,
              })),
          ];
        })),
    {
      capture: async (id, source) => {
        if (id !== productionAccessId)
          throw new Error("Grant production access in Apps.");
        return obs.captureAppImage(source);
      },
      presentation: {
        challenge: (id, queue): ReturnType<PresentationChallenge> =>
          players.challenge(id, queue),
        read: readGlobal,
      },
      discord: integrations.discord,
      play: (bytes, name, deviceId, volume, replace, wait) =>
        audio.play(
          {
            type: "sound",
            assetId: "runtime-file",
            name,
            deviceId,
            volume,
            wait,
          },
          crypto.randomUUID(),
          { bytes, replace },
        ),
    },
    options.isolated ? (options.isolated.hue ?? null) : undefined,
  );
  yield* Effect.addFinalizer(() => Effect.sync(communitySettings.close));
  const plugins = yield* makePlugins(
    {
      store: { orm, events, hostId: options.hostId },
      get port() {
        return getPort();
      },
      changed: views.plugins,
      acceptingWebhooks: () => !maintenance(),
      pluginWebhookVault: options.pluginWebhookVault,
      pluginReadPoll: options.pluginReadPoll,
      players,
      pluginAutomationState: readGlobal,
      pluginPollSecret: communitySettings.withPollSecret,
      pollEpoch: communitySettings.pollEpoch,
      boundAccount: communitySettings.boundAccount,
      readSettings: communitySettings.displayValues,
      pluginRelayStatus: relay.pluginStatus,
      pluginRelayRequest: relay.request,
      pluginWebhooksChanged: () => void relay.announceWebhooks(),
      chatWindow: pluginWindow,
    },
    accountApi,
  ).pipe(Effect.provideService(Metrics, metrics));
  const publications = yield* makePublications(
    options.directory,
    (hash) => communityAssets.read(hash),
    (overlay): Workflow<void> =>
      communitySettings.assertPublicationReady(overlay),
  );
  return { communitySettings, plugins, publications };
});
export const LiveCommunity = Context.Service<
  Effect.Success<ReturnType<typeof makeLiveCommunity>>
>("stream3/LiveCommunity");
export const communityLayer = (...args: Parameters<typeof makeLiveCommunity>) =>
  Layer.effect(LiveCommunity, makeLiveCommunity(...args));
