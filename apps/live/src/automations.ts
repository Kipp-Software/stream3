import { LiveBroadcast } from "./broadcast.ts";
import { LiveAccounts } from "./accounts.ts";
import { EventResources } from "@stream3/live/event-resources";
import { ChatResources } from "@stream3/live/chat/resources";
import { providerSnapshots } from "@stream3/live/automation/provider-snapshots";
import { makeCommunityExtensions } from "@stream3/live/community/extensions";
import { makeTwitchUpcomingAds } from "@stream3/live/accounts/upcoming-ads";
import { twitchUpcomingAds } from "@stream3/live/accounts/upcoming-ads-schema";
import { makeStreamlabsWheel } from "@stream3/live/integrations/streamlabs-wheel-oauth";
import { makeMidiOutput } from "@stream3/live/automation/midi-output";
import { makeAutomations } from "@stream3/live/automation/service";
import { AutomationActions } from "@stream3/live/automation/actions";
import { automationAdapters } from "@stream3/live/automation/adapters";
import { commandExecutor, serialWorkflow } from "@stream3/live/operations";
import { workflow, type Workflow } from "@stream3/workflows";
import { messageDeletion } from "@stream3/live/automation/delete-message";
import * as Context from "effect/Context";
import * as Layer from "effect/Layer";
import { Metrics } from "@stream3/live/metrics/service";
import * as Effect from "effect/Effect";
import { OperationError, RequestError } from "@stream3/workflows/errors";
import { emptyMidiStatus } from "@stream3/contracts";
import { eq } from "drizzle-orm";
import type { LiveOptions, RunBoundary } from "./options.ts";
import type { liveLifecycle } from "./lifecycle.ts";
import { LiveDevices } from "./devices.ts";
import { LiveCommunity } from "./community.ts";
import { LiveIntegrations } from "./event-services.ts";

const makeLiveAutomation = Effect.fn(function* (
  options: Pick<LiveOptions, "hostId" | "isolated" | "pluginWebhookVault">,
  run: RunBoundary,
  {
    maintenance,
    dispatchReady,
  }: Pick<ReturnType<typeof liveLifecycle>, "maintenance" | "dispatchReady">,
  getPort: () => number,
) {
  const eventResources = yield* EventResources;
  const { orm, events } = eventResources;
  const { accounts, accountApi, watchAdSchedule } = yield* LiveAccounts;
  const { chat } = yield* ChatResources;
  const { obs, obsConnections, ensureProduction, audio } = yield* LiveDevices;
  const { broadcast } = yield* LiveBroadcast;
  const metrics = yield* Metrics;
  const { communitySettings, publications } = yield* LiveCommunity;
  const integrations = yield* LiveIntegrations;
  let midiStatus = emptyMidiStatus;
  // Stop and release drain the same queue after command admission closes.
  const drainCommands = serialWorkflow();
  const scheduleCommand = <A>(action: Workflow<A>) =>
    drainCommands(
      Effect.suspend(() =>
        maintenance()
          ? Effect.fail(
              new RequestError("Live maintenance is in progress", 503),
            )
          : action,
      ),
    );
  const executeCommand = commandExecutor(orm, { schedule: scheduleCommand });
  const streamlabsWheel = yield* makeStreamlabsWheel({
    orm,
    hostId: options.hostId,
    origin: () => `http://127.0.0.1:${getPort()}`,
    vault: options.pluginWebhookVault,
  });
  const midiOutput = yield* makeMidiOutput(() => midiStatus);
  const actions =
    options.isolated?.actions ??
    automationAdapters({
      streamlabsWheel,
      midi: midiOutput,
      publication: (id) =>
        workflow(
          publications
            .current(id)
            .pipe(Effect.map((row) => row?.publication?.overlay ?? null)),
        ),
      events,
      obs,
      obsConnection: (id) => obsConnections.resolve(id),
      ensureProduction,
      streaming: broadcast.streaming,
      captureFirstWords: (provider) => accounts.captureFirstWords(provider),
      accounts: accountApi,
      metrics,
      integrations,
      audio,
      executeCommand,
    });
  const automations = yield* makeAutomations(eventResources, {
    isolated: Boolean(options.isolated),
    calculationDraw: options.isolated?.calculationDraw,
    communitySettings: communitySettings.values,
    actionOwner: communitySettings.actionOwner,
    resolveTarget: communitySettings.resolveTarget,
    ownerMessages: () => chat.ownerMessages(),
    connector: options.isolated
      ? options.isolated.connector
      : integrations.execute,
    snapshots: options.isolated
      ? options.isolated.readSnapshot
      : providerSnapshots(orm, accounts),
    readView: communitySettings.readView,
    observeActions: communitySettings.observeActions,
    ownerArchive: options.isolated
      ? undefined
      : async (request, signal, commit) => {
          if (maintenance())
            throw new RequestError("Live is in maintenance.", 409);
          return accounts.youtubeArchive(
            request,
            signal,
            commit
              ? {
                  reviewed: commit.reviewed,
                  authorize: async () => {
                    await run(commit.authorize, {
                      signal,
                    });
                    if (maintenance())
                      throw new RequestError("Live is in maintenance.", 409);
                  },
                }
              : undefined,
          );
        },
    ownerRewards:
      options.isolated?.ownerRewards ??
      (async (signal) => {
        const account = accounts
          .snapshot()
          .find((item) => item.provider === "twitch");
        if (
          maintenance() ||
          account?.status !== "connected" ||
          !account.accountId
        )
          throw new RequestError("Connect Twitch to select a reward.", 409);
        const owner = accounts.captureFirstWords("twitch");
        const catalog = await accounts.audience(
          { provider: "twitch", section: "rewards" },
          signal,
        );
        if (catalog.section !== "rewards" || !catalog.canManage)
          throw new RequestError(
            "Connect Twitch with permission to manage channel point rewards.",
            403,
          );
        return {
          isCurrent: () => !maintenance() && owner.isCurrent(),
          rewards: catalog.data,
        };
      }),
    removeMessage: options.isolated
      ? options.isolated.deleteMessage
        ? messageDeletion(chat, options.isolated.deleteMessage, () =>
            Date.now(),
          )
        : undefined
      : messageDeletion(chat, (...args) =>
          accounts.deleteAuthenticatedMessage(...args),
        ),
    assertCommunityReady: communitySettings.assertReady,
    communityRequest: communitySettings.request,
    appFile: options.isolated
      ? options.isolated.appFile
      : communitySettings.file,
    authorizeCommand: communitySettings.authorizeCommand,
    // Keep the native reservation and permit checks. An isolated
    // adapter can assert the recipient without seeing a private code.
    whisper: options.isolated
      ? (operation, caller, dispatch) =>
          communitySettings.whisper(operation, caller, (send, check) =>
            dispatch({ ...send, text: "[private]" }, check),
          )
      : communitySettings.whisper,
    youtubePresence: {
      identity: () => {
        if (maintenance())
          return {
            status: "unavailable" as const,
            reason: "Live maintenance is in progress.",
          };
        const capture = accounts.captureYoutubePresence();
        return capture.status === "unavailable"
          ? capture
          : {
              ...capture,
              isCurrent: () => !maintenance() && capture.isCurrent(),
            };
      },
      readMetrics: metrics.snapshot,
    },
    twitchPresence: {
      identity: () => {
        const account = accounts
          .snapshot()
          .find((account) => account.provider === "twitch");
        if (
          maintenance() ||
          !account ||
          account.status !== "connected" ||
          !account.accountId
        )
          return {
            status: "unavailable" as const,
            reason: maintenance()
              ? "Live maintenance is in progress."
              : "Connect Twitch in Connections.",
          };
        const capture = accounts.captureFirstWords("twitch");
        return {
          status: "ready" as const,
          accountId: capture.accountId,
          scopes: account.scopes,
          healthy: false,
          isCurrent: () => !maintenance() && capture.isCurrent(),
        };
      },
      readMetrics: metrics.snapshot,
      readLive: (accountId, current, signal) =>
        accounts.readTwitchChatters(accountId, current, signal),
    },
    kickPresence: {
      identity: () => {
        const account = accounts
          .snapshot()
          .find((account) => account.provider === "kick");
        if (
          maintenance() ||
          !account ||
          account.status !== "connected" ||
          !account.accountId ||
          !account.scopes.includes("events:subscribe")
        )
          return {
            status: "unavailable" as const,
            reason: maintenance()
              ? "Live maintenance is in progress."
              : "Connect Kick with events:subscribe in Connections.",
          };
        const current = accounts.kickEventGuard(account.accountId);
        return {
          status: "ready" as const,
          accountId: account.accountId,
          // Subscription health cannot prove the reliable chat inbox is unblocked.
          healthy: false,
          isCurrent: () => !maintenance() && current(),
        };
      },
      readMetrics: metrics.snapshot,
    },
  }).pipe(
    Effect.provideService(AutomationActions, {
      ...actions,
      pendingRestore(step) {
        if (options.isolated) return;
        if (step.type === "chat")
          return accounts.pendingRestore(
            step.provider,
            step.twitchSender === "bot" ||
              step.kickSender === "bot-account" ||
              step.youtubeSender === "bot",
          );
        if (step.type === "platform") {
          const operation = step.operation;
          return accounts.pendingRestore(
            operation.provider,
            operation.type === "twitch-bot-identity-get" ||
              ("role" in operation && operation.role === "bot") ||
              ("twitchSender" in operation && operation.twitchSender === "bot"),
          );
        }
        if (step.type === "first-words-reset")
          return accounts.pendingRestore(step.provider);
        if (step.type === "core") {
          if (step.operation.type === "app-whisper-code")
            return accounts.pendingRestore("twitch");
          if (
            step.operation.type === "broadcast-snapshot" ||
            step.operation.type === "emote-catalog"
          )
            return accounts.pendingRestore(step.operation.platform);
        }
      },
      execute: (...args: Parameters<typeof actions.execute>) =>
        Effect.gen(function* () {
          if (!(yield* dispatchReady))
            return yield* Effect.fail(
              new OperationError(
                "failure",
                "Live is in maintenance. The action was not dispatched.",
              ),
            );
          return yield* actions.execute(...args);
        }),
    }),
  );
  const upcomingAds = yield* makeTwitchUpcomingAds({
    identity: () => accounts.upcomingAdIdentity(),
    demand: (accountId) =>
      automations.eventDemand("stream3.twitch.ad.upcoming", accountId),
    observe: (freshAfter, signal) =>
      accounts.upcomingAdObservation(freshAfter, signal),
    read: workflow(
      orm
        .select()
        .from(twitchUpcomingAds)
        .where(eq(twitchUpcomingAds.id, 1))
        .get()
        .pipe(Effect.map((row) => row?.checkpoint)),
    ),
    save: (expectedRevision, checkpoint) =>
      workflow(
        orm.transaction(() =>
          Effect.gen(function* () {
            const prior = yield* orm
              .select()
              .from(twitchUpcomingAds)
              .where(eq(twitchUpcomingAds.id, 1))
              .get();
            if ((prior?.checkpoint.revision ?? 0) !== expectedRevision)
              throw new RequestError("Upcoming-ad checkpoint changed", 409);
            yield* orm
              .insert(twitchUpcomingAds)
              .values({ id: 1, checkpoint })
              .onConflictDoUpdate({
                target: twitchUpcomingAds.id,
                set: { checkpoint },
              });
          }),
        ),
      ),
    reconcile: events.reconcileUniqueInput,
    accept: events.acceptUniqueInputs,
  });

  yield* watchAdSchedule(upcomingAds.scheduleChanged);
  const communityExtensions = yield* makeCommunityExtensions(
    orm,
    automations.readDefinition,
    {
      status: automations.runStatus,
      admit: (id, requestId) =>
        automations.invokeInTransaction(
          { id, requestId, fields: {} },
          Effect.succeed("community-extension"),
        ),
      cancelInTransaction: automations.cancelInTransaction,
    },
    communitySettings.assertReady,
  );
  return {
    automations,
    communityExtensions,
    streamlabsWheel,
    midiOutput,
    executeCommand,
    scheduleCommand,
    drainCommands,
    upcomingAds,
    midi: {
      read: () => midiStatus,
      update: (value: typeof midiStatus) => {
        midiStatus = value;
      },
    },
  };
});
export const LiveAutomation = Context.Service<
  Effect.Success<ReturnType<typeof makeLiveAutomation>>
>("stream3/LiveAutomation");
export const automationLayer = (
  ...args: Parameters<typeof makeLiveAutomation>
) => Layer.effect(LiveAutomation, makeLiveAutomation(...args));
