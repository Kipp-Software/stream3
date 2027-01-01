import type { AccountProvider } from "@stream3/contracts";
import type { RunBoundary } from "./options.ts";
import { LiveRemote } from "./remote.ts";
import { forkLiveStartup } from "@stream3/live/activation";
import { accountService } from "@stream3/live/accounts/api";
import {
  admitYoutubeSubscribers,
  readYoutubeSubscriberSummary,
} from "@stream3/live/youtube-subscribers";
import { admitKickEmoteBatch } from "@stream3/live/accounts/kick-emote-intake";
import {
  makeRewardCounters,
  type RewardCounterHooks,
} from "@stream3/live/accounts/reward-counters";
import {
  makeRewardGroups,
  type RewardGroupHooks,
} from "@stream3/live/accounts/reward-groups";
import {
  makeRewardBaselines,
  type RewardBaselineHooks,
} from "@stream3/live/accounts/reward-baselines";
import {
  makeModeratorRestorations,
  type ModeratorRestorationHooks,
} from "@stream3/live/accounts/moderator-restorations";
import { resolveTwitchPyramidRow } from "@stream3/live/chat/emotes";
import { MetricsRepository } from "@stream3/live/metrics/repository";
import { Accounts, type AccountsHooks } from "@stream3/live/accounts/service";
import { ChatResources } from "@stream3/live/chat/resources";
import { EventResources } from "@stream3/live/event-resources";
import { Metrics } from "@stream3/live/metrics/service";
import { makeUserGroups, type UserGroupHooks } from "@stream3/live/user-groups";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schedule from "effect/Schedule";
import { makeProviderIntake } from "./event-intake.ts";
import { FeedDemand, SharedReads, TwitchIntake } from "./event-services.ts";
import { LiveViews } from "./views.ts";

type Options = Pick<
  Parameters<typeof Accounts.make>[0],
  "hostId" | "origin" | "vault" | "api" | "runEvents"
> & {
  maintenance: () => boolean;
  delivery: NonNullable<AccountsHooks["delivery"]>;
  run: RunBoundary;
};

// Provider SDKs call Promise hooks. Only these callbacks cross back into
// the process runtime. Acquisition, recovery and release stay in the layer.
const makeLiveAccounts = Effect.fn(function* (options: Options) {
  const { maintenance, run: runProvider } = options;
  const eventResources = yield* EventResources;
  const { orm, events } = eventResources;
  const { emotes, chat } = yield* ChatResources;
  const reads = yield* SharedReads;
  const metrics = yield* Metrics;
  const metricsRepository = yield* MetricsRepository;
  const demand = yield* FeedDemand;
  const twitchIntake = yield* TwitchIntake;
  // Registered before Accounts so the final provider disconnects are included.
  yield* Effect.addFinalizer(() => twitchIntake.drain);
  const views = yield* LiveViews;
  const adapt =
    <Args extends unknown[], A, E>(
      method: (...args: Args) => Effect.Effect<A, E>,
    ) =>
    (...args: Args) =>
      runProvider(method(...args));
  const baselineRepository = makeRewardBaselines(orm);
  const counterRepository = makeRewardCounters(orm);
  yield* counterRepository.startup();
  const rewardCounters: RewardCounterHooks = {
    readViewer: adapt(counterRepository.readViewer),
    prepareViewerReset: adapt(counterRepository.prepareViewerReset),
    resetViewer: adapt(counterRepository.resetViewer),
    prepareReset: adapt(counterRepository.prepareReset),
    reset: adapt(counterRepository.reset),
    list: adapt(counterRepository.list),
    save: adapt(counterRepository.save),
    forget: adapt(counterRepository.forget),
  };
  const userGroupRepository = makeUserGroups(orm);
  const userGroups: UserGroupHooks = {
    groupsForUser: adapt(userGroupRepository.groupsForUser),
    list: adapt(userGroupRepository.list),
    find: adapt(userGroupRepository.find),
    save: adapt(userGroupRepository.save),
    delete: adapt(userGroupRepository.delete),
    contains: adapt(userGroupRepository.contains),
    mutate: adapt(userGroupRepository.mutate),
  };
  const groupRepository = makeRewardGroups(orm);
  const rewardGroups: RewardGroupHooks = {
    list: adapt(groupRepository.list),
    get: adapt(groupRepository.get),
    find: adapt(groupRepository.find),
    save: adapt(groupRepository.save),
    forget: adapt(groupRepository.forget),
  };
  const rewardBaselines: RewardBaselineHooks = {
    list: adapt(baselineRepository.list),
    get: adapt(baselineRepository.get),
    capture: adapt(baselineRepository.capture),
    forget: adapt(baselineRepository.forget),
    restoreLocal: adapt(baselineRepository.restoreLocal),
  };
  const restorationRepository = makeModeratorRestorations(orm);
  yield* restorationRepository.recoverInterrupted();
  const moderatorRestorations: ModeratorRestorationHooks = {
    reserve: adapt(restorationRepository.reserve),
    transition: adapt(restorationRepository.transition),
    supersede: adapt(restorationRepository.supersede),
    snapshotDue: adapt(restorationRepository.snapshotDue),
    get: adapt(restorationRepository.get),
    history: adapt(restorationRepository.history),
    recoverInterrupted: adapt(restorationRepository.recoverInterrupted),
  };
  const { relay } = yield* LiveRemote;
  let adScheduleChanged: (() => void) | undefined;
  // Accounts installs the callback now. Sessions start only after activation,
  // once intake has been bound to this account owner.
  const ingestEvent: AccountsHooks["event"] = (...args) =>
    runProvider(admitEvent(...args));
  const accounts = yield* Accounts.make({
    hostId: options.hostId,
    get origin() {
      return options.origin;
    },
    vault: options.vault,
    api: options.api,
    reads,
    runEvents: options.runEvents,
    rewardBaselines,
    rewardGroups,
    userGroups,
    twitchPyramids: {
      read: adapt(events.twitchPyramidStatus),
      configure: adapt(events.configureTwitchPyramid),
      emotes: {
        retain: (channelId) => emotes.retainTwitch(channelId),
        resolve: (origin) =>
          resolveTwitchPyramidRow(
            origin,
            emotes.snapshotTwitch(
              origin.source_broadcaster_user_id || origin.broadcaster_user_id,
            ),
          ),
      },
    },
    twitchSubCounter: {
      read: adapt(metricsRepository.twitchSubCounterStatus),
      configure: adapt(metricsRepository.configureTwitchSubCounter),
      prepareSet: adapt(metricsRepository.prepareTwitchSubCounterSet),
      set: adapt(metricsRepository.setTwitchSubCounter),
    },
    twitchLatestSubscriber: adapt(metricsRepository.latestTwitchSubscriber),
    twitchUsers: {
      activityHistory: adapt(events.twitchActivityHistory),
      select: adapt(events.selectTwitchUsers),
      status: adapt(events.twitchUserHistory),
      forget: adapt(events.forgetTwitchUsers),
    },
    kickUsers: {
      select: adapt(events.selectKickUsers),
      status: adapt(events.kickUserHistory),
      forget: adapt(events.forgetKickUsers),
    },
    youtubeUsers: {
      status: adapt(events.youtubeUserHistory),
      forget: adapt(events.forgetYoutubeUsers),
    },
    hypeTrainObservations: {
      status: adapt(metrics.hypeTrainStatus),
      reset: adapt(metrics.resetHypeTrain),
    },
    rewardCounters,
    moderatorRestorations,
    hooks: {
      youtubeSubscribers: {
        status: (accountId) =>
          runProvider(readYoutubeSubscriberSummary(orm, accountId)),
        observe: (frame, authority) =>
          runProvider(
            admitYoutubeSubscribers(eventResources, frame, {
              ...authority,
              isCurrent: () => !maintenance() && authority.isCurrent(),
            }),
          ),
      },
      youtubeBroadcasts: {
        status: adapt(metricsRepository.youtubeBroadcastStatus),
        plan: adapt(metricsRepository.youtubeBroadcastPlan),
        change: (change, authority) =>
          runProvider(
            metricsRepository.youtubeBroadcastChange(change, {
              ...authority,
              isCurrent: () => !maintenance() && authority.isCurrent(),
            }),
          ),
        gap: adapt(metricsRepository.youtubeBroadcastGap),
        retire: adapt(metricsRepository.youtubeBroadcastRetire),
        observe: (frame, batch, selectedId, current, metricError, retrying) => {
          const isCurrent = () => !maintenance() && current();
          return runProvider(
            metricsRepository
              .ingest({
                kind: "batch",
                batch,
                admission: {
                  accountId: frame.accountId,
                  isCurrent,
                  deadline: Number.MAX_SAFE_INTEGER,
                  youtubeBroadcast: { frame, selectedId, metricError },
                },
              })
              .pipe(
                Effect.tapError((error) =>
                  Effect.sync(() => {
                    if ((error.retryable || error.persistence) && isCurrent())
                      retrying?.(error.message);
                  }),
                ),
                Effect.retry({
                  while: (error) =>
                    (error.retryable === true || error.persistence === true) &&
                    isCurrent(),
                  schedule: Schedule.spaced("1 second"),
                }),
              ),
          );
        },
      },
      kickEmotes: (batch) =>
        runProvider(
          admitKickEmoteBatch({
            ...batch,
            isCurrent: () => !maintenance() && batch.isCurrent(),
            accept: (inputs, observedAt, fence) =>
              events.acceptUniqueInputs(inputs, observedAt, fence),
          }),
          { signal: batch.signal },
        ),
      eventDemand: demand,
      delivery: (provider, healthy) => options.delivery(provider, healthy),
      configure: adapt(metrics.configure),
      event: ingestEvent,
      adScheduleChanged: () => adScheduleChanged?.(),
      operational: twitchIntake.accept,
      kickLifecycle: async (input, at) => {
        await runProvider(
          events.acceptUniqueInputs([input], at, {
            isCurrent: () => !maintenance(),
          }),
        );
      },
      lifecycle: twitchIntake.retainLifecycle,
      emotes: twitchIntake.acceptEmotes,
      operationalGap: twitchIntake.gap,
      changed: views.host,
      resetChat: (provider) => chat.reset(provider),
      clearChat: (channelId) =>
        chat.moderate({ platform: "twitch", channelId }),
      relayAccount: relay.account,
    },
  });
  const { admitEvent, acceptKick } = makeProviderIntake({
    events,
    metrics,
    chat,
    maintenance,
    accountId: (provider) =>
      accounts.snapshot().find((item) => item.provider === provider)
        ?.accountId ?? undefined,
    kickChatInternal: (input) => accounts.kickChatInternal(input),
    kickEventGuard: (id) => accounts.kickEventGuard(id),
    relayEvent: (event) => accounts.relayEvent(event),
  });
  const accountApi = accountService(orm, () => accounts, chat);
  yield* Effect.promise(() => accounts.initialize()).pipe(
    forkLiveStartup("Account initialization"),
  );
  return {
    accountsReady: (provider: AccountProvider) => accounts.restored(provider),
    watchAdSchedule: (onChange: () => void) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          adScheduleChanged = onChange;
        }),
        () =>
          Effect.sync(() => {
            adScheduleChanged = undefined;
          }),
      ),
    accounts,
    accountApi,
    userGroups,
    ingestEvent,
    acceptKick,
  };
});

export const LiveAccounts = Context.Service<
  Effect.Success<ReturnType<typeof makeLiveAccounts>>
>("stream3/LiveAccounts");
export const liveAccountsLayer = (options: Options) =>
  Layer.effect(LiveAccounts, makeLiveAccounts(options));
