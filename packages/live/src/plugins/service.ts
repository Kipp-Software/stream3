import {
  authenticatedPluginPoll,
  type PollSecretBroker,
} from "./authenticated-poll.ts";
import { makeNativeOAuth } from "../integrations/oauth.ts";
import { createPatreonOAuthStrategy } from "../integrations/patreon-oauth.ts";
import { createFourthwallOAuthStrategy } from "../integrations/fourthwall-oauth.ts";
import {
  type WebhookHeaders,
  type PluginJson,
  type AccountProvider,
  type PluginWebhook,
  type PluginSource,
  type PluginRelayCommand,
  type AccountConnection,
  type PluginRelayStatus,
  decodeOutput,
  validatePluginJson,
} from "@stream3/contracts";
import * as Effect from "effect/Effect";
import { eq } from "drizzle-orm";

import { workflow, external, type Workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import type { RouteHandlers } from "../api-router.ts";
import { Metrics } from "../metrics/service.ts";
import { pluginHandlers } from "./catalog.ts";
import { componentPlayers, playbackSource } from "./players.ts";
import { communityPlugins } from "./schema.ts";
import type { PlayerReport, Overlay } from "@stream3/contracts";
import { makePluginRuntime } from "./runtime.ts";
import { createPluginPollClient } from "./poll.ts";
import { makePluginWebhooks } from "./webhooks.ts";
import { systemPluginWebhookVault, type PluginWebhookVault } from "./vault.ts";
import type { EventResources } from "../event-resources.ts";

export { componentPlayers };

/** Owns host plugin source projections, webhook lifecycle and relay revision checks. */
export function makePlugins(
  options: {
    players?: ReturnType<typeof componentPlayers>;
    store: Pick<EventResources, "orm" | "events"> & { hostId: string };
    port: number;
    nativeOAuthOrigin?: string;
    changed: () => void;
    pluginPollSecret: PollSecretBroker;
    pollEpoch: (appId: string) => symbol | undefined;
    boundAccount?: (pluginId: string, key: string) => string | undefined;
    pluginAutomationState: (key: string) => Effect.Effect<PluginJson, unknown>;
    readSettings?: Parameters<typeof makePluginRuntime>[0]["readSettings"];
    chatWindow: NonNullable<
      Parameters<typeof makePluginRuntime>[0]["chatWindow"]
    >;
    pluginReadPoll?: (url: string, signal: AbortSignal) => Promise<string>;
    pluginWebhookVault?: PluginWebhookVault;
    acceptingWebhooks?: () => boolean;
    pluginWebhooksChanged?: () => void;
    pluginRelayStatus?: (
      id: string,
      revision: number,
    ) => PluginRelayStatus | undefined;
    pluginRelayRequest?: (
      command: PluginRelayCommand,
      signal: AbortSignal,
    ) => Promise<unknown>;
  },
  accounts: { snapshot: () => AccountConnection[] },
) {
  return Effect.gen(function* () {
    const { store, changed } = options;
    const metrics = yield* Metrics;
    const webhooks = yield* makePluginWebhooks(
      store,
      options.pluginWebhookVault ?? systemPluginWebhookVault(store.hostId),
      options.acceptingWebhooks,
    );
    const oauth = yield* makeNativeOAuth({
      get origin() {
        return options.nativeOAuthOrigin ?? `http://127.0.0.1:${options.port}`;
      },
      webhooks,
      relayStatus: options.pluginRelayStatus,
      changed: () => {
        changed();
        options.pluginWebhooksChanged?.();
      },
      strategies: {
        patreon: createPatreonOAuthStrategy(),
        fourthwall: createFourthwallOAuthStrategy(),
      },
    });
    const pollClient = createPluginPollClient();
    const connectedAccount = (provider: AccountProvider, id?: string) =>
      accounts
        .snapshot()
        .find(
          (account) =>
            account.provider === provider &&
            account.status === "connected" &&
            (!id || account.accountId === id),
        );
    const plugins = yield* makePluginRuntime({
      pollEpoch: options.pollEpoch,
      readAutomationState: options.pluginAutomationState,
      readSettings: options.readSettings,
      readAuthenticatedPoll: authenticatedPluginPoll(
        options.pluginPollSecret,
        pollClient.readAuthorized,
      ),
      webhookEpoch: webhooks.displayEpoch,
      readWebhook: (pluginId, sourceId, provider) =>
        Effect.gen(function* () {
          const display = yield* webhooks.display(pluginId, sourceId, provider);
          if (!display.enabled)
            return yield* Effect.fail(
              new Error("Configure this webhook first."),
            );
          const { event } = display;
          if (!event) return {};
          if (provider === "generic") {
            return {
              id: event.id,
              type: event.type,
              receivedAt: event.received,
              payload: validatePluginJson(event.json),
            };
          }
          const latest = store.events.recent.find(
            (activity) =>
              activity.sourceId === event.source &&
              activity.id ===
                JSON.stringify([
                  event.source,
                  event.id,
                  activity.arrivalSequence,
                ]),
          );
          const data: PluginJson = latest
            ? {
                id: latest.id,
                name: latest.name,
                type: latest.type,
                message: latest.message ?? "",
                amount: latest.amount ?? null,
                currency: latest.currency ?? null,
                fields: latest.fields ?? {},
              }
            : {};
          return data;
        }),
      readPoll: options.pluginReadPoll ?? pollClient.read,
      chatWindow: options.chatWindow,
      changed,
      accountId: (provider, pluginId, settingKey) => {
        const id =
          settingKey && pluginId
            ? options.boundAccount?.(pluginId, settingKey)
            : undefined;
        if (settingKey && !id) return undefined;
        return connectedAccount(provider, id)?.accountId ?? undefined;
      },
      readConnected: (source, accountId) =>
        Effect.gen(function* () {
          const account = connectedAccount(source.provider, accountId);
          if (!account?.accountId)
            return yield* Effect.fail(
              new Error(`Connect ${source.provider} to use this source.`),
            );
          switch (source.topic) {
            case "chat":
              return options.chatWindow(source, account.accountId, 1);
            case "alerts": {
              const latest = store.events.recent.find(
                (activity) =>
                  activity.platform === source.provider &&
                  !activity.targetOverlayId &&
                  !activity.targetLayerId &&
                  Date.parse(activity.createdAt) >= (account.connectedAt ?? 0),
              );
              return latest
                ? {
                    id: latest.id,
                    type: latest.type,
                    name: latest.name,
                    message: latest.message ?? "",
                    detail: latest.detail,
                    amount: latest.amount ?? null,
                    currency: latest.currency ?? null,
                  }
                : {};
            }
            case "metrics": {
              const snapshot = yield* metrics.snapshot;
              return {
                provider: source.provider,
                values: Object.fromEntries(
                  Object.values(snapshot.metrics)
                    .filter((reading) => reading.sourceId === source.provider)
                    .map((reading) => [
                      reading.key
                        .replace(`${source.provider}.`, "")
                        .replaceAll(".", "_"),
                      reading.status === "unavailable" ? null : reading.value,
                    ]),
                ),
              };
            }
          }
        }),
    });
    const webhookMetadata = (webhook: PluginWebhook): PluginWebhook => ({
      ...webhook,
      relay: options.pluginRelayStatus?.(webhook.id, webhook.revision),
      lastReceivedAt: webhook.lastReceivedAt ?? null,
    });
    const requestPluginRelay = (command: PluginRelayCommand) =>
      workflow(
        Effect.gen(function* () {
          const current = (yield* webhooks.list).find(
            (webhook) => webhook.id === command.sourceId,
          );
          if (!current || current.revision !== command.revision)
            return yield* Effect.fail(
              new RequestError(
                "Webhook configuration changed. Refresh before reviewing queued events.",
                409,
              ),
            );
          const request = options.pluginRelayRequest;
          if (!request)
            return yield* Effect.fail(
              new RequestError(
                "Connect a gateway to review queued events",
                503,
              ),
            );
          return yield* external((signal) => request(command, signal));
        }),
      );
    const catalog = pluginHandlers(store);
    const players = options.players ?? componentPlayers();
    const installed = (pluginId: string) =>
      store.orm
        .select()
        .from(communityPlugins)
        .where(eq(communityPlugins.id, pluginId))
        .pipe(Effect.map((rows) => rows[0]?.json));
    const playerReport = (
      report: PlayerReport,
      overlay: Overlay,
      generation: number,
    ) =>
      workflow(
        Effect.gen(function* () {
          const layer = overlay.layers.find((l) => l.id === report.layerId);
          if (!layer?.plugin) throw new RequestError("Unknown player", 404);
          const plugin = yield* installed(layer.plugin.manifest.id);
          const source = playbackSource(overlay, report, plugin ?? undefined);
          const value = yield* options.pluginAutomationState(source.key);
          if (
            (yield* installed(source.pluginId))?.revision !==
            source.pluginRevision
          )
            throw new RequestError("Reopen the current player", 409);
          return players.report({ ...source, generation }, report, value);
        }),
      );
    const notifyWebhooks = Effect.sync(() => {
      changed();
      options.pluginWebhooksChanged?.();
    });
    const changeCatalog = <A>(
      pluginId: string,
      sources: readonly PluginSource[],
      change: Workflow<A>,
    ) =>
      webhooks.changeCatalog(pluginId, sources, ({ project }) =>
        Effect.gen(function* () {
          const result = yield* change;
          yield* project(() => players.close(pluginId));
          yield* store.orm.$client.afterCommit(notifyWebhooks);
          return result;
        }),
      );
    const handlers = {
      "/api/plugins/players": (input) =>
        workflow(
          Effect.gen(function* () {
            if (
              (yield* installed(input.pluginId))?.revision !==
              input.pluginRevision
            )
              throw new RequestError("Refresh the installed app", 409);
            return players.control(input);
          }),
        ),
      "/api/plugins/data": ({ overlay }) => plugins.read(overlay),
      ...catalog,
      "/api/plugins/install": (input) =>
        changeCatalog(
          input.preview.manifest.id,
          input.preview.manifest.sources,
          catalog["/api/plugins/install"](input),
        ),
      "/api/plugins/remove": (input) =>
        changeCatalog(input.id, [], catalog["/api/plugins/remove"](input)),
      "/api/plugins/webhooks/inbox": (input) =>
        requestPluginRelay({
          sourceId: input.id,
          revision: input.expectedRevision,
          action: "inspect",
        }).pipe(
          Effect.map((result) =>
            decodeOutput("/api/plugins/webhooks/inbox", result),
          ),
        ),
      "/api/plugins/webhooks/discard": (input) =>
        requestPluginRelay({
          sourceId: input.id,
          revision: input.expectedRevision,
          action: "discard",
          ids: input.ids,
        }).pipe(
          Effect.map((result) =>
            decodeOutput("/api/plugins/webhooks/discard", result),
          ),
        ),
      "/api/plugins/webhooks": () =>
        webhooks.list.pipe(
          Effect.map((webhooks) => ({
            webhooks: webhooks.map(webhookMetadata),
          })),
        ),
      "/api/plugins/webhooks/configure": (input) =>
        webhooks
          .configure(input)
          .pipe(Effect.map(webhookMetadata), Effect.ensuring(notifyWebhooks)),
    } satisfies RouteHandlers<"plugins">;
    return {
      oauth,
      handlers,
      playerReport,
      challenge: players.challenge,
      unpublish: (overlayId: string) => players.unpublish(overlayId),
      read: plugins.read,
      relayRegistrations: webhooks.relayRegistrations,
      finishRetirements: webhooks.finishRetirements,
      authorizeSocket: webhooks.authorizeSocket,
      acceptRelay: (id: string, revision: number, event: unknown) =>
        webhooks
          .acceptRelay(id, revision, event)
          .pipe(Effect.tap(() => Effect.sync(changed))),
      accept: (
        id: string,
        body: string,
        authorization?: string,
        headers?: WebhookHeaders,
      ) =>
        webhooks
          .accept(id, body, authorization, headers)
          .pipe(Effect.tap(() => Effect.sync(changed))),
    };
  });
}
export type PresentationChallenge = ReturnType<
  typeof componentPlayers
>["challenge"];
