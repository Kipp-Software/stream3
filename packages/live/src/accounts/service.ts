import { forkLiveConsumer } from "../activation.ts";
import { loadPowerUps, powerUpPath } from "./twitch-custom-power-ups.ts";
import { AccountInventory } from "./controls/inventory.ts";
import { ChannelCatalogs } from "./channel-catalogs.ts";
import { providerEndpoint } from "@stream3/providers/testing-transport";
import {
  rejectBeforeDispatch,
  type AccountRequestObserver,
  type AccountAccessOptions,
  type AccountOperationOptions,
} from "./controls/authority.ts";
import { makeTwitchOperations } from "./controls/twitch.ts";
import { YoutubeControls } from "./controls/youtube.ts";
import { KickControls } from "./controls/kick.ts";
import { actingAccountControls } from "./controls/actors.ts";
import { TwitchBotOwner } from "./twitch-bot-owner.ts";
import { YoutubeBroadcastMonitor } from "./youtube-broadcast-monitor.ts";
import { abortable } from "./abortable.ts";
import { makeYoutubeIntake } from "./youtube-intake.ts";
import { credentialMessage } from "../credential-error.ts";

import { hasEventDemand } from "../automation/event-demand.ts";
import {
  makeTwitchPyramidIntake,
  TwitchPyramidError,
  type TwitchPyramidHooks,
} from "./twitch-pyramids.ts";
import { collectYoutubeSubscribers } from "@stream3/providers/youtube-subscribers";
import {
  makeYoutubeSubscriberObserver,
  type YoutubeSubscriberHooks,
} from "./youtube-subscribers.ts";
import {
  collectTwitchChatters,
  twitchAudienceDurationMs,
  type TwitchChattersSnapshot,
} from "@stream3/providers/twitch-chatters";
import { isYoutubeSupportType } from "@stream3/providers/youtube-support-events";
import { isYoutubeMembershipType } from "@stream3/providers/youtube-membership-events";
import { isYoutubeModeType } from "@stream3/providers/youtube-mode-events";
import { type YoutubeBroadcastHooks } from "./youtube-broadcasts.ts";
import {
  YoutubeUserHistoryError,
  type YoutubeUserHooks,
} from "../youtube-users.ts";
import type { TwitchUserHooks } from "../twitch-users.ts";
import { makeTwitchIrcMetadata } from "./twitch-irc-metadata.ts";
import { makeTwitchChatContext } from "./twitch-chat-context.ts";
import {
  executeTwitchSubCounterGet,
  executeTwitchSubCounterSet,
  TwitchSubCounterError,
  type TwitchSubCounterHooks,
} from "./twitch-sub-counter.ts";
import {
  executeTwitchLatestSubscriber,
  latestSubscriberFailure,
  latestSubscriberObservation,
} from "./twitch-latest-subscriber.ts";
import {
  executeTwitchUserSelection,
  TwitchUserSelectionError,
  twitchUserSelectionFailure,
} from "./twitch-users.ts";
import {
  executeTwitchGuestStar,
  twitchGuestStarFailure,
  matchesTwitchGuestStarMutation,
  projectTwitchGuestStarMutationDetails,
} from "./twitch-guest-star.ts";
import {
  executeYoutubeBroadcasterInfo,
  youtubeUserInfoFailure,
} from "./youtube-user-info.ts";
import type { KickEmoteAdmission } from "./kick-emote-intake.ts";
import type { KickUserHooks } from "../kick-users.ts";
import {
  KickRandomUsersError,
  kickRandomUsersFailure,
  decodeKickRandomUsersResult,
} from "./kick-random-users.ts";
import {
  twitchPyramidAccountLimit,
  twitchUserGroupFacts,
  twitchPyramidUserLimit,
  type TwitchPyramidState,
  type TwitchPyramidStatus,
  type TwitchPyramidConfigure,
  resolveKickUserCount,
  youtubeSupportReadScopes,
  youtubeChatMessageEvent,
  youtubePresenceEvent,
  youtubeNewSubscriberEvent,
  type YoutubeKnownUsersForget,
  type YoutubeBroadcastMonitoringChange,
  type TwitchKnownUsersForget,
  type TwitchLatestSubscriberObservation,
  type TwitchSubCounterConfigure,
  type TwitchSubCounterStatus,
  type TwitchSubCounterState,
  twitchSubCounterAccountLimit,
  type TwitchIrcMetadataStatus,
  type TwitchIrcMetadataNotice,
  isSelectedIrcMetadataEvent,
  twitchGuestStarRequiredScopes,
  type TwitchGuestStarOperation,
  type TwitchGuestStarMutationPlan,
  type TwitchGuestStarSessionDetails,
  KickRandomUsersPlanSchema,
  type KickKnownUsersForget,
  platformActionCatalog,
  alertProviderEvents,
  alertProviderEventAuthorized,
  type Activity,
  type AutomationInput,
  twitchOperationalDescriptors,
  type UserGroupOperation,
  type UserGroupPlan,
  type LocalUserGroupSave,
  type TwitchChatStep,
  type TwitchChatSendPlan,
  type TwitchChatOperation,
  type TwitchChatAnnouncementPlan,
  type TwitchChatPinPlan,
  type TwitchConnectionEvent,
  type TwitchBotEvent,
  type TwitchBotStatus,
  type KickBotStatus,
  type YoutubeBotStatus,
  type YoutubeChatSendPlan,
  type TwitchConnectionProfile,
  TwitchEmoteFieldsSchema,
  TwitchChatSendResultSchema,
  type RewardGroup,
  type RewardGroupList,
  type RewardGroupSave,
  type TwitchRewardUpdateOperation,
  type TwitchRewardUpdatePlan,
  type TwitchRewardBaseline,
  type TwitchRewardBaselineCapture,
  type TwitchRewardBaselineList,
  type TwitchRewardRedemptionOperation,
  type TwitchRewardRedemptionPlan,
  type TwitchRewardCooldownRead,
  validateLiveCommand,
  type AccountConnection,
  type TwitchSubscriptionInventory,
  type TwitchTitleOperation,
  type TwitchCategoryOperation,
  type TwitchStreamMarkerOperation,
  type TwitchTagsOperation,
  type TwitchTeamInfoOperation,
  type TwitchClearChatPlan,
  type TwitchStreamMarkerPlan,
  type TwitchCategoryPlan,
  type RewardCounter,
  type RewardCounterProvider,
  type RewardCounterList,
  type RewardCounterSave,
  type YoutubeBroadcastTarget,
  type AccountDestination,
  type LiveCommand,
  liveCapabilities,
  type ChatMessage,
  type AccountProvider,
  type AccountLogin,
  type SourceConfig,
  type PlatformEvent,
  type TwitchModeratorRestorationJob,
  type TwitchModeratorRestorationHistory,
  type TwitchModeratorRestorationRecovery,
  type AutomationPlatformResult,
  type PlatformPreparationPlan,
  type AudienceQuery,
  type KickChat,
  type KickChatSendPlan,
  YoutubeChatSendResultSchema,
  youtubeChatStepError,
  type YoutubeChatStep,
  twitchCustomPowerUpManageScope,
  twitchCustomPowerUpReadScopes,
  rewardAccountProvider,
  rewardResource,
} from "@stream3/contracts";
import { executeKickUserInfo, kickUserInfoFailure } from "./kick-user-info.ts";

import type { EventDemand } from "../automation/event-demand.ts";
import { twitchDemand, twitchChatSourceDemand } from "./twitch-demand.ts";
import {
  providerReads,
  providerDataOrigins,
  shareableProviderRead,
  type ProviderReads,
  type ReadFreshness,
} from "@stream3/providers/shared-reads";
import {
  executeTwitchUserInfo,
  userInfoObservation,
  userInfoFailure,
} from "./twitch-user-info.ts";
import {
  readTwitchUserRelationships,
  markMissingTwitchUserPermissions,
} from "./twitch-user-relationships.ts";
import {
  type TwitchClipCreateAdmission,
  clipCreationObservation,
  observeClipCreation,
  clipCreationBody,
  clipCreationFailure,
  clipDownloadFailure,
  executeTwitchClipCreate,
  executeTwitchClipDownloads,
} from "./twitch-clips.ts";
import { twitchBotWhisperInputId } from "../activity-journal.ts";
import { unavailableWhisperFacts } from "./twitch-whisper-context.ts";
import type { TwitchWhisperProjection } from "./operational-intake.ts";
import { runTwitchBttvEmotes } from "./twitch-bttv-emotes.ts";
import { makeSevenTVObservers } from "./seventv-emotes.ts";
import type { ChannelEmoteStream } from "./emote-observer.ts";
import { readTwitchConnectionProfile } from "@stream3/providers/twitch-connection-profile";
import type { TwitchOperationalObservation } from "./twitch-operational.ts";
import {
  enrichTwitchChannelLifecycle,
  TwitchChannelLifecycleError,
} from "./twitch-channel-lifecycle.ts";
import {
  enrichTwitchHypeTrain,
  TwitchHypeTrainError,
  HypeTrainResetError,
  type HypeTrainObservationHooks,
} from "./twitch-hype-train.ts";
import { projectTwitchChannelCoordination } from "@stream3/providers/twitch-channel-coordination";
import {
  enrichTwitchChannelCoordination,
  TwitchChannelCoordinationError,
} from "./twitch-channel-coordination.ts";
import {
  twitchChatActions,
  executeTwitchChatSend,
  executeTwitchChatOperation,
  twitchChatDelivery,
  twitchChatFailure,
  type TwitchChatDelivery,
  type TwitchChatAdmission,
  type TwitchChatSelection,
} from "./twitch-chat.ts";
import { executeUserGroup, UserGroupError } from "./user-group-operation.ts";
import type { UserGroupHooks } from "../user-groups.ts";

import { executeTwitchTeamInfo, teamInfoFailure } from "./twitch-team-info.ts";
import {
  executeTwitchClearChat,
  clearChatFailure,
  TwitchClearChatError,
  type TwitchClearChatAdmission,
} from "./twitch-clear-chat.ts";
import { executeTwitchTags, tagsFailure } from "./twitch-tags.ts";
import {
  executeTwitchStreamMarker,
  streamMarkerDetails,
  streamMarkerFailure,
} from "./twitch-stream-marker.ts";
import {
  executeTwitchCategory,
  categoryFailure,
  type TwitchCategoryAdmission,
} from "./twitch-category.ts";
import {
  executeTwitchTitle,
  titleFailure,
  type TwitchTitleAdmission,
} from "./twitch-title.ts";

import {
  executeRewardCounterReset,
  RewardCounterResetError,
} from "./reward-counter-reset.ts";
import type { RewardCounterHooks } from "./reward-counters.ts";

import {
  executeTwitchRewardConfigure,
  TwitchRewardConfigureError,
} from "./twitch-reward-configure.ts";
import {
  rewardBatchExecution,
  rewardBatchFailure,
  observeRewardBatchDispatch,
} from "./reward-batch.ts";
import type { RewardGroupHooks } from "./reward-groups.ts";
import {
  executeRewardGroup,
  RewardGroupError,
} from "./reward-group-operation.ts";
import {
  executeTwitchRewardUpdate,
  rewardUpdateDetails,
  rewardUpdateFailure,
  TwitchRewardUpdateError,
  type TwitchRewardUpdateAdmission,
} from "./twitch-reward-update.ts";
import {
  readTwitchRewardBaseline,
  rewardBaselineFailure,
  TwitchRewardBaselineError,
} from "./twitch-reward-baselines.ts";
import {
  executeTwitchRewardText,
  rewardTextFailure,
} from "./twitch-reward-text.ts";
import type { RewardBaselineHooks } from "./reward-baselines.ts";
import { readTwitchRewardRedemptionFacts } from "./twitch-reward-facts.ts";
import {
  executeTwitchRewardManagement,
  rewardManagementExecution,
  rewardManagementFailure,
  observeRewardManagementDispatch,
  type TwitchRewardManagementOperation,
} from "./twitch-reward-management.ts";
import {
  executeTwitchRewardRedemption,
  rewardRedemptionDetails,
  rewardRedemptionFailure,
  type TwitchRewardRedemptionAdmission,
} from "./twitch-reward-redemption.ts";
import {
  readTwitchRewardCooldown,
  rewardCooldownReadFailure,
} from "./twitch-reward-cooldown.ts";

import { RequestError, OperationError } from "@stream3/workflows/errors";
import { restoreModerator } from "./twitch-restoration.ts";
import type { ModeratorRestorationHooks } from "./moderator-restorations.ts";

import type { AccountRequest } from "./provider-live.ts";
import { TwitchBanError } from "./twitch-ban.ts";

import { type TwitchModerationDispatch } from "./twitch-shield.ts";
import {
  captureYoutubeAuthority,
  twitchCapturedEventScopes,
  type AccountEventAuthority,
} from "./event-authority.ts";

import { youtubeMetadataFailure } from "./youtube-metadata.ts";
import { decodeTwitchLiveStream } from "@stream3/providers/twitch-ads";
import {
  adFailure,
  executeTwitchAd,
  type TwitchAdOperation,
  TwitchAdError,
  type AdDispatchState,
} from "./twitch-ads.ts";
import { readYoutubePolls } from "./youtube-polls.ts";
import { YoutubeChatWriteError } from "./youtube-chat-write.ts";

import { readKickRewards, executeKickRedemption } from "./kick-rewards.ts";
import { readAudience } from "./audience.ts";
import * as Schema from "effect/Schema";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import {
  bindPlatformControls,
  type ControlSource,
  type PlatformOperation,
  type Prepare,
} from "./automation.ts";

import { prepareAccountBroadcast, youtubeStudioCatalog } from "./broadcast.ts";
import { LiveAccounts } from "./live.ts";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

import {
  AccountProviders,
  providers,
  twitchScopes,
  twitchBotScopes,
  youtubeScopes,
  pkce,
  formRequest,
  decodeTokens,
  decodeProvider,
  ProviderError,
  SignInError,
  signInMessage,
  type AccountSession,
  type Tokens,
} from "@stream3/providers/accounts";
import {
  systemVault,
  credentialProvider,
  credentialRole,
  type AccountCredentialKey,
  type SessionVault,
} from "./vault.ts";
import {
  twitchEvents,
  type youtubeEvents,
  kickEvents,
  type EventHooks,
  type TwitchBotChatControl,
  type TwitchBotWhisperControl,
} from "./events.ts";

function storageUnavailable(error: unknown) {
  return credentialMessage(
    error,
    "System credential storage is unavailable.",
    "Unlock your keychain and try again.",
  );
}

function authorizationRejected(error: unknown): error is ProviderError {
  return (
    error instanceof ProviderError &&
    (error.status === 401 ||
      [
        "invalid_grant",
        "invalid_token",
        "expired_token",
        "invalid_client",
        "unauthorized_client",
      ].includes(error.reason))
  );
}

export type AccountsHooks = {
  youtubeBroadcasts?: YoutubeBroadcastHooks;
  youtubeSubscribers?: YoutubeSubscriberHooks;
  kickEmotes?: (
    batch: Omit<KickEmoteAdmission, "accept"> & { signal: AbortSignal },
  ) => Promise<void>;
  eventDemand?: EventDemand;
  adScheduleChanged?: () => void;
  operational?: (
    observation: TwitchOperationalObservation,
    projection?: TwitchWhisperProjection,
  ) => Promise<void>;
  operationalGap?: EventHooks["operationalGap"];
  emotes?: (
    observations: readonly TwitchOperationalObservation[],
    isCurrent: () => boolean,
  ) => Promise<void>;
  kickLifecycle?: (input: AutomationInput, observedAt: number) => Promise<void>;
  lifecycle?: (observation: TwitchOperationalObservation) => boolean;
  configure: (
    source: SourceConfig,
    credentials: { accessToken: string; clientId: string },
  ) => Promise<unknown>;
  event: (
    event: PlatformEvent,
    authority?: AccountEventAuthority,
  ) => Promise<unknown>;
  changed: () => void;
  delivery?: (provider: AccountProvider, healthy: boolean) => void;
  relayAccount: (accountId: string | null) => void;
  resetChat?: (provider: AccountProvider) => void;
  clearChat?: (channelId: string) => void;
};
type Login = {
  consumed?: boolean;
  previousStatus: AccountConnection["status"];
  state: string;
  verifier?: string;
  expiresAt: number;
  controller: AbortController;
  task?: Promise<void>;
};
type Worker = {
  controller: AbortController;
  task: Promise<void>;
  stop?: () => void;
};

type ConnectionIdentity = {
  state:
    | { type: "validating" }
    | { type: "loading"; controller: AbortController }
    | { type: "settled"; profile: TwitchConnectionProfile };
};

type AccountOwner = {
  restored: Deferred.Deferred<void>;
  connectionIdentity?: ConnectionIdentity;
  authorization:
    | { type: "anonymous"; session?: never }
    | { type: "authenticated"; session: AccountSession };
  lifecycle: "open" | "disconnecting" | "closed";
  connection: AccountConnection;
  login?: Login;
  worker?: Worker;
  refreshing?: Promise<AccountSession>;
  tail: Promise<unknown>;
  generation: number;
  chatBindingRevision: number;
  validatedAt?: number;
  operations: Set<AbortController>;
  accountReads: Set<AbortController>;
  videoId?: string;
  chatId?: string;
};
class RewardCounterError extends RequestError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(message);
  }
}
const ownerKeys: AccountCredentialKey[] = [
  ...providers,
  "twitch-bot",
  "kick-bot",
  "youtube-bot",
];

export class Accounts {
  readonly channelCatalogs = new ChannelCatalogs();
  currentProvider(provider: "kick" | "twitch" | "youtube") {
    const owner = this.owner(provider);
    const identity = owner.connectionIdentity;
    const accountId = owner.authorization.session?.accountId;
    const current = () =>
      !this.stopping &&
      owner.lifecycle === "open" &&
      owner.connection.status === "connected" &&
      owner.connectionIdentity === identity &&
      owner.authorization.session?.accountId === accountId;
    return accountId && current() ? { accountId, current } : undefined;
  }
  private readonly ownedReads: ProviderReads;
  private readonly kickControls: KickControls;
  private readonly youtubeControls: YoutubeControls;
  readonly automationControl;
  readonly reservedControl;
  private readonly sevenTV = makeSevenTVObservers();
  private get reads() {
    return this.options.reads ?? this.ownedReads;
  }
  private owners = new Map<AccountCredentialKey, AccountOwner>();
  private owner(provider: AccountCredentialKey) {
    return this.owners.get(provider)!;
  }
  private lifetime = new AbortController();
  private readonly bot = new TwitchBotOwner(this.lifetime.signal);
  private projection: AccountConnection[] = [];
  private botProjection: TwitchBotStatus;
  private stopping = false;
  private pyramidSettings?: TwitchPyramidState;
  private pyramidReadDueAt = Infinity;
  private pyramidReadFailures = 0;
  private pyramids?: {
    accountId: string;
    resource: ReturnType<typeof makeTwitchPyramidIntake>;
    isCurrent: () => boolean;
  };
  private notificationMetadata?: {
    accountId: string;
    resource: ReturnType<typeof makeTwitchIrcMetadata>;
    isCurrent: () => boolean;
  };
  private twitchChatContext?: ReturnType<typeof makeTwitchChatContext>;
  private relayOnline = false;
  private kickReconcile?: AbortController;
  private twitchSubscriptionReader?: () => Promise<TwitchSubscriptionInventory>;
  private twitchSubscriptionRead?: {
    reader: () => Promise<TwitchSubscriptionInventory>;
    task: Promise<TwitchSubscriptionInventory>;
  };
  async twitchSubscriptionDiagnostics(): Promise<TwitchSubscriptionInventory> {
    const owner = this.owner("twitch");
    if (owner.authorization.type !== "authenticated")
      return { status: "unavailable", reason: "disconnected" };
    const reader = this.twitchSubscriptionReader;
    if (!reader) return { status: "unavailable", reason: "not-listening" };
    if (this.twitchSubscriptionRead?.reader === reader)
      return this.twitchSubscriptionRead.task;
    const identity = owner.connectionIdentity;
    const task = (async () => {
      const result = await reader();
      if (
        owner.authorization.type !== "authenticated" ||
        owner.connectionIdentity !== identity
      )
        throw new RequestError(
          "Twitch account changed while reading subscription diagnostics.",
        );
      if (this.twitchSubscriptionReader !== reader)
        return { status: "unavailable", reason: "not-listening" } as const;
      return result;
    })();
    this.twitchSubscriptionRead = { reader, task };
    const settled = () => {
      if (this.twitchSubscriptionRead?.task === task)
        this.twitchSubscriptionRead = undefined;
    };
    void task.then(settled, settled);
    return task;
  }
  private kickHealth: Pick<AccountConnection, "events" | "eventError"> = {
    events: "connecting",
    eventError: null,
  };
  private live = new LiveAccounts(() => {
    const owner = this.owner("youtube");
    const id = this.youtubeTarget?.broadcastId ?? owner.videoId;
    return id ? { id, chatId: owner.chatId } : undefined;
  });
  private youtubeRefresh?: Promise<void>;
  private youtubeTarget: YoutubeBroadcastTarget | null = null;
  private youtubeTargetChanged = false;
  private readonly youtubeIntake: ReturnType<typeof makeYoutubeIntake>;
  private readonly youtubeBroadcastMonitor: YoutubeBroadcastMonitor;
  private readonly youtubeSubscriberObserver: ReturnType<
    typeof makeYoutubeSubscriberObserver
  >;
  private subscriberDemandStop?: () => void;
  readonly vault: SessionVault;
  readonly api: AccountProviders;
  static make(options: {
    hostId: string;
    origin: string;
    hooks: AccountsHooks;
    env?: NodeJS.ProcessEnv;
    vault?: SessionVault;
    api?: AccountProviders;
    runEvents?: boolean;
    reads?: ProviderReads;
    twitchEmoteStreams?: Partial<Record<"bttv" | "7tv", ChannelEmoteStream>>;
    kickEmoteStream?: ChannelEmoteStream;
    youtubeEventStream?: typeof youtubeEvents;
    twitchEventStream?: (
      hooks: EventHooks,
      signal: AbortSignal,
    ) => Promise<void>;
    twitchIrcMetadataEndpoint?: string;
    rewardBaselines?: RewardBaselineHooks;
    rewardGroups?: RewardGroupHooks;
    userGroups?: UserGroupHooks;
    kickUsers?: KickUserHooks;
    twitchUsers?: TwitchUserHooks;
    twitchSubCounter?: TwitchSubCounterHooks;
    twitchPyramids?: TwitchPyramidHooks;
    twitchLatestSubscriber?: (
      accountId: string,
      current: () => boolean,
    ) => Promise<TwitchLatestSubscriberObservation | undefined>;
    youtubeUsers?: YoutubeUserHooks;
    rewardCounters?: RewardCounterHooks;
    hypeTrainObservations?: HypeTrainObservationHooks;
    moderatorRestorations?: ModeratorRestorationHooks;
  }) {
    return Effect.gen(function* () {
      const wakeups = new Map<
        AccountCredentialKey,
        Queue.Queue<number | null>
      >();
      for (const provider of ownerKeys)
        wakeups.set(provider, yield* Queue.sliding<number | null>(1));
      const restorationWake = yield* Queue.sliding<void>(1);
      const accounts: Accounts = yield* Effect.acquireRelease(
        Effect.sync(() => new Accounts(options, wakeups, restorationWake)),
        (owner) => Effect.promise(() => owner.close()),
      );
      if (options.hooks.youtubeSubscribers && options.hooks.eventDemand) {
        yield* Effect.acquireRelease(
          Effect.sync(() => {
            const stop = options.hooks.eventDemand!.subscribe(() => {
              accounts.youtubeSubscriberObserver.reconcile();
              accounts.schedule("youtube");
              options.hooks.changed();
            });
            accounts.subscriberDemandStop = stop;
            return stop;
          }),
          (stop) => Effect.sync(stop),
        );
      }
      for (const provider of ownerKeys) {
        const wake = wakeups.get(provider)!;
        yield* Effect.gen(function* () {
          while (!accounts.stopping) {
            let delay = yield* Queue.take(wake);
            while (delay !== null && !accounts.stopping) {
              const next = yield* Effect.raceFirst(
                Queue.take(wake).pipe(
                  Effect.map((value) => ({
                    type: "reschedule" as const,
                    value,
                  })),
                ),
                Effect.sleep(delay).pipe(
                  Effect.as({ type: "refresh" as const }),
                ),
              );
              if (next.type === "reschedule") {
                delay = next.value;
                continue;
              }
              const refreshed = yield* Effect.tryPromise(async (signal) => {
                // Refresh can rotate a shared credential. Detach this waiter on
                // interruption while the account finishes saving the new pair.
                await abortable(signal, () => accounts.refresh(provider));
                signal.throwIfAborted();
                if (
                  accounts.owner(provider).connection?.status === "reconnecting"
                )
                  await accounts.activate(provider);
                if (provider === "twitch")
                  await accounts.retryTwitchPyramidSettings();
              }).pipe(
                Effect.as(true),
                Effect.catch(() =>
                  Effect.logWarning(
                    "Scheduled account refresh failed",
                    provider,
                  ).pipe(Effect.as(false)),
                ),
              );
              if (refreshed && provider === "youtube") {
                // The observers own one active read each. Join them as children
                // of this timer without delaying the next token rotation.
                if (Date.now() >= accounts.youtubeSubscriberObserver.dueAt())
                  yield* Effect.forkChild(
                    Effect.tryPromise(() =>
                      accounts.pollYoutubeSubscribers(),
                    ).pipe(
                      Effect.catch(() =>
                        Effect.logWarning("YouTube subscriber poll failed"),
                      ),
                    ),
                  );
                if (
                  options.hooks.youtubeBroadcasts &&
                  options.runEvents !== false &&
                  !accounts.youtubeBroadcastMonitor.pending &&
                  Date.now() >= accounts.youtubeBroadcastMonitor.dueAt
                )
                  yield* Effect.forkChild(
                    Effect.tryPromise((signal) =>
                      accounts.pollYoutubeBroadcasts(signal),
                    ).pipe(
                      Effect.catch(() =>
                        Effect.logWarning("YouTube broadcast poll failed"),
                      ),
                    ),
                  );
              }
              if (
                accounts.owner(provider).connection?.status !== "auth-required"
              )
                accounts.schedule(provider);
              break;
            }
          }
        }).pipe(
          forkLiveConsumer("Account refresh", () =>
            accounts.schedule(provider),
          ),
        );
      }
      if (options.moderatorRestorations)
        yield* Effect.gen(function* () {
          while (!accounts.stopping) {
            const delay = yield* Effect.tryPromise((signal) =>
              accounts.restorationTick(signal),
            ).pipe(
              Effect.catch(() =>
                Effect.logWarning("Moderator restoration check failed").pipe(
                  Effect.as(30000),
                ),
              ),
            );
            if (accounts.stopping) break;
            if (delay === null) yield* Queue.take(restorationWake);
            else
              yield* Effect.raceFirst(
                Queue.take(restorationWake),
                Effect.sleep(Math.max(1000, Math.min(delay, 2147483647))),
              );
          }
        }).pipe(forkLiveConsumer("Moderator restoration checks"));
      return accounts;
    });
  }
  private constructor(
    readonly options: {
      hostId: string;
      origin: string;
      hooks: AccountsHooks;
      env?: NodeJS.ProcessEnv;
      vault?: SessionVault;
      api?: AccountProviders;
      runEvents?: boolean;
      reads?: ProviderReads;
      twitchEmoteStreams?: Partial<Record<"bttv" | "7tv", ChannelEmoteStream>>;
      kickEmoteStream?: ChannelEmoteStream;
      youtubeEventStream?: typeof youtubeEvents;
      twitchEventStream?: (
        hooks: EventHooks,
        signal: AbortSignal,
      ) => Promise<void>;
      twitchIrcMetadataEndpoint?: string;
      rewardBaselines?: RewardBaselineHooks;
      rewardGroups?: RewardGroupHooks;
      userGroups?: UserGroupHooks;
      kickUsers?: KickUserHooks;
      twitchUsers?: TwitchUserHooks;
      twitchSubCounter?: TwitchSubCounterHooks;
      twitchPyramids?: TwitchPyramidHooks;
      twitchLatestSubscriber?: (
        accountId: string,
        current: () => boolean,
      ) => Promise<TwitchLatestSubscriberObservation | undefined>;
      youtubeUsers?: YoutubeUserHooks;
      rewardCounters?: RewardCounterHooks;
      hypeTrainObservations?: HypeTrainObservationHooks;
      moderatorRestorations?: ModeratorRestorationHooks;
    },
    private readonly wakeups: Map<
      AccountCredentialKey,
      Queue.Queue<number | null>
    >,
    private readonly restorationWake: Queue.Queue<void>,
  ) {
    this.ownedReads = providerReads({ request: options.api?.request });
    this.kickControls = new KickControls({
      access: (...args) => this.withLiveAccount(...args),
      account: (provider) => this.owner(provider),
      stopping: () => this.stopping,
      metadata: (...args) => this.live.withMetadata(...args),
      rewardGroups: this.options.rewardGroups,
    });
    this.youtubeControls = new YoutubeControls({
      access: (...args) => this.withLiveAccount(...args),
      account: (provider) => this.owner(provider),
    });
    const controls = this.makeAutomationControls();
    this.automationControl = controls.automationControl;
    this.reservedControl = controls.reservedControl;
    this.youtubeIntake = makeYoutubeIntake({
      stream: options.youtubeEventStream,
      status: options.hooks.youtubeBroadcasts?.status,
      selectedId: () =>
        this.owner("youtube").videoId ?? this.youtubeTarget?.broadcastId,
      publish: (events, error) =>
        this.update("youtube", { events, eventError: error ?? null }),
    });
    this.youtubeBroadcastMonitor = new YoutubeBroadcastMonitor({
      hooks: options.hooks.youtubeBroadcasts,
      account: () => this.owner("youtube"),
      stopping: () => this.stopping,
      signal: this.lifetime.signal,
      selectedBroadcastId: () =>
        this.youtubeTarget?.accountId ===
        this.owner("youtube").connection.accountId
          ? this.youtubeTarget?.broadcastId
          : this.owner("youtube").videoId,
      changed: () => options.hooks.changed(),
      monitoredChanged: () => this.youtubeIntake.refreshMonitored(),
      schedule: () => this.schedule("youtube"),
      wake: () => {
        if (options.runEvents !== false)
          Queue.offerUnsafe(this.wakeups.get("youtube")!, 0);
      },
      run: (operation, request) =>
        this.withLiveAccount(
          "youtube",
          (_account, read, check) => operation(read, check),
          {
            signal: request.signal,
            expectedReadStatus: request.expectedStatus,
            requiredScopes: youtubeSupportReadScopes,
            capturedCurrent: request.current,
            accountOnly: true,
          },
        ),
    });
    this.vault = options.vault ?? systemVault(options.hostId);
    this.api =
      options.api ??
      new AccountProviders(
        options.env ?? process.env,
        options.hostId,
        options.origin,
      );
    for (const provider of ownerKeys) {
      const setupHint = this.api.setupHint(credentialProvider(provider));
      this.owners.set(provider, {
        restored: Deferred.makeUnsafe<void>(),
        authorization: { type: "anonymous" },
        lifecycle: "open",
        generation: 0,
        chatBindingRevision: 0,
        operations: new Set(),
        accountReads: new Set(),
        tail: Promise.resolve(),
        connection: {
          provider: credentialProvider(provider),
          configured: !setupHint,
          setupHint,
          status: "disconnected",
          accountId: null,
          displayName: null,
          connectedAt: null,
          scopes: [],
          error: null,
          events: "offline",
          eventError: null,
        },
      });
    }
    this.botProjection = Object.freeze<TwitchBotStatus>({
      ...this.owner("twitch-bot").connection,
      provider: "twitch",
      whisperEvents: { status: "offline", error: null },
    });
    this.owner("twitch-bot").connection = this.botProjection;
    for (const connection of ownerKeys.map(
      (provider) => this.owner(provider).connection,
    )) {
      Object.freeze(connection.scopes);
      Object.freeze(connection);
    }
    this.youtubeSubscriberObserver = makeYoutubeSubscriberObserver({
      hooks: options.hooks.youtubeSubscribers,
      identity: () => {
        const owner = this.owner("youtube"),
          session = owner.authorization.session,
          accountId = session?.accountId ?? null;
        if (
          !session ||
          owner.lifecycle !== "open" ||
          owner.connection.status !== "connected" ||
          this.stopping
        )
          return {
            status: "unavailable",
            accountId,
            reason: "Connect YouTube before observing channel subscribers.",
          };
        if (
          !youtubeSupportReadScopes.some((scope) =>
            session.scopes.includes(scope),
          )
        )
          return {
            status: "unavailable",
            accountId,
            reason:
              "Reconnect YouTube with read access before observing channel subscribers.",
          };
        const generation = owner.generation,
          scopes = JSON.stringify([...session.scopes].sort());
        return {
          status: "ready",
          accountId: session.accountId,
          key: JSON.stringify([session.accountId, generation, scopes]),
          isCurrent: () =>
            !this.stopping &&
            owner.lifecycle === "open" &&
            owner.connection.status === "connected" &&
            owner.generation === generation &&
            owner.authorization.session?.accountId === session.accountId &&
            JSON.stringify(
              [...(owner.authorization.session?.scopes ?? [])].sort(),
            ) === scopes,
        };
      },
      demanded: (accountId) => {
        const selection = options.hooks.eventDemand?.events(
          "youtube",
          accountId ?? "",
        );
        return (
          selection?.type === "all" ||
          (selection?.type === "events" &&
            selection.events.has(youtubeNewSubscriberEvent))
        );
      },
      read: (accountId, id, observedAt, signal, current) =>
        this.withLiveAccount(
          "youtube",
          async (account, request, check) => {
            if (account.accountId !== accountId)
              throw new RequestError(
                "YouTube account changed before the subscriber scan.",
                409,
              );
            return collectYoutubeSubscribers({
              id,
              accountId,
              observedAt,
              request,
              check,
              signal,
            });
          },
          {
            signal: AbortSignal.any([
              signal,
              this.lifetime.signal,
              AbortSignal.timeout(20000),
            ]),
            expectedReadStatus: 200,
            requiredScopes: youtubeSupportReadScopes,
            capturedCurrent: current,
            accountOnly: true,
          },
        ),
      changed: () => options.hooks.changed(),
      wake: () => this.schedule("youtube"),
    });
    this.publish();
  }
  youtubeSubscribersStatus() {
    return this.youtubeSubscriberObserver.status();
  }
  pollYoutubeSubscribers() {
    return this.youtubeSubscriberObserver.poll();
  }
  botSnapshot(): TwitchBotStatus {
    return this.botProjection;
  }
  kickBotSnapshot(): KickBotStatus {
    return this.owner("kick-bot").connection as KickBotStatus;
  }
  youtubeBotSnapshot(): YoutubeBotStatus {
    return this.owner("youtube-bot").connection as YoutubeBotStatus;
  }
  snapshot() {
    return this.projection;
  }
  private kickTransitions = Promise.resolve();
  private pendingTransitions = 0;
  private retainKick(
    event: "account.authenticated" | "chat.connected" | "chat.disconnected",
    accountId: string,
  ) {
    const accept = this.options.hooks.kickLifecycle;
    if (!accept || this.stopping) return;
    const observedAt = Date.now();
    const gap = () => {
      if (this.owner("kick").connection.accountId === accountId)
        this.update("kick", {
          eventError:
            "Kick readiness delivery was interrupted. Refresh the account snapshot before acting.",
        });
    };
    if (this.pendingTransitions >= 64) {
      gap();
      return;
    }
    this.pendingTransitions++;
    const input: AutomationInput = {
      id: randomUUID(),
      type: "event",
      event: `stream3.kick.${event}`,
      source: "kick",
      userId: "",
      fields: { account_id: accountId, observed_at: observedAt },
    };
    this.kickTransitions = this.kickTransitions
      .then(() => accept(input, observedAt))
      .catch(gap)
      .finally(() => {
        this.pendingTransitions--;
      });
  }
  private publish() {
    this.projection = providers.map(
      (provider) => this.owner(provider).connection!,
    );
    Object.freeze(this.projection);
  }
  private update(
    provider: AccountCredentialKey,
    value: Partial<AccountConnection> & {
      whisperEvents?: TwitchBotStatus["whisperEvents"];
    },
  ) {
    const connection = this.owner(provider).connection!;
    if (
      Object.entries(value).every(([key, next]) => {
        const previous = connection[key as keyof AccountConnection];
        return key === "scopes" && Array.isArray(next)
          ? connection.scopes.length === next.length &&
              connection.scopes.every((scope, index) => scope === next[index])
          : Object.is(previous, next);
      })
    )
      return;
    const scopes = value.scopes ? [...value.scopes] : connection.scopes;
    Object.freeze(scopes);
    if (provider === "twitch-bot") {
      this.botProjection = Object.freeze({
        ...connection,
        whisperEvents: this.botProjection.whisperEvents,
        ...value,
        scopes,
        provider: "twitch",
      });
      this.owner(provider).connection = this.botProjection;
    } else
      this.owner(provider).connection = Object.freeze({
        ...connection,
        ...value,
        scopes,
      });
    this.publish();
    if (provider === "kick") {
      const ready = (state: AccountConnection) =>
        state.status === "connected" && state.events === "listening"
          ? state.accountId
          : null;
      const before = ready(connection),
        after = ready(this.owner(provider).connection);
      if (before !== after) {
        if (before) this.retainKick("chat.disconnected", before);
        if (after) this.retainKick("chat.connected", after);
      }
    }
    if (
      credentialRole(provider) !== "bot" &&
      (value.events !== undefined || value.status !== undefined)
    )
      this.options.hooks.delivery?.(
        credentialProvider(provider),
        this.owner(provider).connection.status === "connected" &&
          this.owner(provider).connection.events === "listening",
      );
    this.options.hooks.changed();
    if (
      provider === "youtube" &&
      ("status" in value || "scopes" in value || "accountId" in value)
    ) {
      this.youtubeSubscriberObserver.reconcile();
      if (
        this.owner(provider).connection.status === "connected" ||
        this.owner(provider).connection.status === "reconnecting"
      )
        this.schedule(provider);
    }
    if (provider === "twitch") this.wakeRestorations();
  }
  private exclusive<T>(
    provider: AccountCredentialKey,
    run: () => Promise<T>,
  ): Promise<T> {
    const task = (this.owner(provider).tail ?? Promise.resolve())
      .catch(() => {})
      .then(run);
    this.owner(provider).tail = task;
    return task;
  }
  restored(provider: AccountProvider) {
    return Deferred.isDoneUnsafe(this.owner(provider).restored);
  }
  /** Initial restoration is distinct from connectivity. The action still
   * checks the current connection and permissions after this wait. */
  pendingRestore(provider: AccountProvider, bot = false) {
    const broadcaster = this.owner(provider).restored;
    const sender = bot ? this.owner(`${provider}-bot`).restored : broadcaster;
    if (Deferred.isDoneUnsafe(broadcaster) && Deferred.isDoneUnsafe(sender))
      return;
    return Deferred.await(broadcaster).pipe(
      Effect.andThen(Deferred.await(sender)),
      Effect.timeoutOrElse({
        duration: "10 seconds",
        orElse: () =>
          Effect.fail(
            new RequestError(
              `Still restoring ${provider}. Check Connections before running the action again.`,
              503,
            ),
          ),
      }),
    );
  }
  private async checkKickSetup() {
    // A relay may exist without registered Kick credentials. Expose that setup state honestly.
    if (!this.api.setupHint("kick")) {
      try {
        const readiness = decodeProvider(
          Schema.Struct({ configured: Schema.Boolean }),
          await this.api.broker("status", {}, this.lifetime.signal),
        );
        if (this.stopping) return;
        if (!readiness.configured)
          for (const provider of ["kick", "kick-bot"] as const)
            this.update(provider, {
              configured: false,
              setupHint:
                "Configure Kick OAuth and a public HTTPS webhook URL on the account relay.",
            });
      } catch {
        if (this.stopping) return;
        for (const provider of ["kick", "kick-bot"] as const)
          this.update(provider, {
            configured: false,
            setupHint:
              "Account relay is unavailable. Restart the relay to enable Kick sign-in.",
          });
      }
    }
  }
  async initialize() {
    const generations = new Map(
      ownerKeys.map((provider) => [provider, this.owner(provider).generation]),
    );
    const kickSetup = this.checkKickSetup();
    await Promise.all(
      ownerKeys.map(async (provider) => {
        try {
          if (credentialProvider(provider) === "kick") await kickSetup;
          if (this.stopping) return;
          const session = await this.vault.read(provider);
          if (
            !session ||
            this.stopping ||
            this.owner(provider).generation !== generations.get(provider)
          )
            return;
          this.owner(provider).authorization = {
            type: "authenticated",
            session: session,
          };
          this.update(provider, {
            accountId: session.accountId,
            displayName: session.displayName,
            connectedAt: session.connectedAt,
            scopes: session.scopes,
            status: "reconnecting",
          });
          const incarnation: ConnectionIdentity | undefined =
            provider === "twitch" || provider === "twitch-bot"
              ? { state: { type: "validating" } }
              : undefined;
          if (incarnation) {
            this.cancelConnectionProfile(provider);
            this.owner(provider).connectionIdentity = incarnation;
          }
          // Refresh/validate restored sessions before starting API polling or event delivery.
          await this.refresh(provider, true);
          await this.exclusive(provider, async () => {
            if (
              this.stopping ||
              this.owner(provider).lifecycle !== "open" ||
              (provider === "twitch" || provider === "twitch-bot"
                ? this.owner(provider).connectionIdentity !== incarnation ||
                  this.owner(provider).authorization.session?.accountId !==
                    session.accountId
                : this.owner(provider).generation !== generations.get(provider))
            )
              return;
            if (provider === "twitch") {
              const profile = await this.loadConnectionProfile(
                this.owner(provider).authorization.session!,
                incarnation,
              );
              if (!profile) return;
              this.retainConnection(
                "stream3.twitch.account.authenticated",
                profile,
              );
            }
            if (provider === "kick")
              this.retainKick("account.authenticated", session.accountId);
            await this.activate(provider, 3);
          });
        } catch (error) {
          if (
            this.stopping ||
            this.owner(provider).generation !== generations.get(provider)
          )
            return;
          const saved =
            this.owner(provider).authorization.type === "authenticated";
          const rejected = authorizationRejected(error);
          if (saved && !rejected) this.schedule(provider);
          this.update(provider, {
            status: saved
              ? rejected
                ? "auth-required"
                : "reconnecting"
              : "error",
            error:
              error instanceof ProviderError &&
              error.reason === "kick-bot-relay-outdated"
                ? signInMessage(error)
                : saved
                  ? rejected
                    ? "Saved account authorization was rejected. Reconnect your account."
                    : error instanceof ProviderError
                      ? error.message
                      : credentialMessage(
                          error,
                          "Saved session could not be restored. Restoration will retry.",
                          "Check the connection and credential storage.",
                        )
                  : storageUnavailable(error),
          });
        } finally {
          Deferred.doneUnsafe(this.owner(provider).restored, Effect.void);
        }
      }),
    );
  }
  async begin(
    provider: AccountProvider,
    role: "broadcaster" | "bot" = "broadcaster",
    signal?: AbortSignal,
  ): Promise<AccountLogin> {
    return this.beginOwner(
      role === "bot" &&
        (provider === "twitch" || provider === "kick" || provider === "youtube")
        ? `${provider}-bot`
        : provider,
      signal,
    );
  }
  private async beginOwner(
    provider: AccountCredentialKey,
    signal?: AbortSignal,
  ): Promise<AccountLogin> {
    signal?.throwIfAborted();
    this.abortLive(provider);
    this.owner(provider).generation =
      (this.owner(provider).generation ?? 0) + 1;
    return this.exclusive(provider, async () => {
      if (this.stopping) throw new Error("Host is shutting down");
      if (this.owner(provider).lifecycle === "disconnecting")
        throw new Error("Account is disconnecting. Try again shortly.");
      if (this.api.setupHint(credentialProvider(provider)))
        throw new Error(this.api.setupHint(credentialProvider(provider))!);
      this.cancel(provider);
      // Probe secure persistence before obtaining credentials; never silently fall back.
      try {
        await this.vault.read(provider);
      } catch (error) {
        throw new Error(storageUnavailable(error));
      }
      if (this.stopping || this.owner(provider).lifecycle === "disconnecting")
        throw new Error("Account connection was canceled");
      signal?.throwIfAborted();
      const login: Login = {
        previousStatus: this.owner(provider).connection!.status,
        state: randomBytes(32).toString("base64url"),
        expiresAt: Date.now() + 600000,
        controller: new AbortController(),
      };
      // Once the authorization URL is returned, the account owns polling.
      const starting = signal
        ? AbortSignal.any([signal, login.controller.signal])
        : login.controller.signal;
      this.owner(provider).login = login;
      this.update(provider, { status: "authorizing", error: null });
      try {
        if (credentialProvider(provider) === "youtube") {
          const proof = pkce();
          login.verifier = proof.verifier;
          const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
          url.search = new URLSearchParams({
            client_id: this.api.clientId(credentialProvider(provider)),
            redirect_uri: `${this.options.origin}/oauth/callback/youtube`,
            response_type: "code",
            scope: youtubeScopes.join(" "),
            access_type: "offline",
            prompt: "consent select_account",
            state: login.state,
            code_challenge: proof.challenge,
            code_challenge_method: "S256",
          }).toString();
          const timer = setTimeout(() => {
            if (this.owner(provider).login === login) {
              this.cancel(provider);
              this.update(provider, { error: "Sign-in expired. Try again." });
            }
          }, 600000);
          login.controller.signal.addEventListener(
            "abort",
            () => clearTimeout(timer),
            {
              once: true,
            },
          );
          return {
            url: providerEndpoint(url.href),
            expiresAt: login.expiresAt,
          };
        }
        if (credentialProvider(provider) === "kick") {
          const result = decodeProvider(
            Schema.Struct({ url: Schema.String, ticket: Schema.String }),
            await this.api.broker(
              provider === "kick-bot" ? "bot/start" : "start",
              { role: credentialRole(provider) },
              starting,
            ),
          );
          starting.throwIfAborted();
          const url = new URL(result.url);
          if (
            url.protocol !== "https:" ||
            url.hostname !== "id.kick.com" ||
            url.pathname !== "/oauth/authorize" ||
            url.username ||
            url.password ||
            url.port
          )
            throw new Error("Invalid Kick sign-in address");
          login.state = result.ticket;
          login.task = this.pollKick(provider, login);
          return {
            url: providerEndpoint(result.url),
            expiresAt: login.expiresAt,
          };
        }
        const device = decodeProvider(
          Schema.Struct({
            device_code: Schema.String,
            verification_uri: Schema.String,
            user_code: Schema.String,
            expires_in: Schema.optional(Schema.Number),
            interval: Schema.optional(Schema.Number),
          }),
          await this.api.request(
            "https://id.twitch.tv/oauth2/device",
            formRequest({
              client_id: this.api.clientId(credentialProvider(provider)),
              scopes: (provider === "twitch-bot"
                ? twitchBotScopes
                : twitchScopes
              ).join(" "),
            }),
            starting,
          ),
        );
        starting.throwIfAborted();
        if (
          typeof device.device_code !== "string" ||
          typeof device.verification_uri !== "string" ||
          typeof device.user_code !== "string"
        )
          throw new ProviderError(502, "invalid-device-code");
        const url = new URL(device.verification_uri);
        if (
          url.protocol !== "https:" ||
          url.hostname !== "www.twitch.tv" ||
          url.pathname !== "/activate" ||
          url.username ||
          url.password
        )
          throw new ProviderError(502, "invalid-login-url");
        login.expiresAt =
          Date.now() +
          Math.min(600000, Number(device.expires_in) * 1000 || 600000);
        login.task = this.pollTwitch(
          provider,
          login,
          device.device_code,
          Math.max(5, Number(device.interval) || 5),
        );
        return {
          url: providerEndpoint(url.href),
          userCode: device.user_code,
          expiresAt: login.expiresAt,
        };
      } catch (error) {
        this.cancel(provider);
        this.update(provider, {
          error: signInMessage(error),
        });
        throw new Error(signInMessage(error));
      }
    });
  }
  cancel(
    provider: AccountCredentialKey,
    role: "broadcaster" | "bot" = "broadcaster",
  ) {
    if (
      role === "bot" &&
      (provider === "twitch" || provider === "kick" || provider === "youtube")
    )
      provider = `${provider}-bot`;
    const login = this.owner(provider).login;
    login?.controller.abort();
    this.owner(provider).login = undefined;
    if (login) this.update(provider, { status: login.previousStatus });
  }
  private async pollTwitch(
    provider: AccountCredentialKey,
    login: Login,
    deviceCode: string,
    interval: number,
  ) {
    const signal = login.controller.signal;
    try {
      while (!signal.aborted && Date.now() < login.expiresAt) {
        await sleep(interval * 1000, undefined, { signal });
        try {
          const response = await this.api.request(
            "https://id.twitch.tv/oauth2/token",
            formRequest({
              client_id: this.api.clientId("twitch"),
              scopes: (provider === "twitch-bot"
                ? twitchBotScopes
                : twitchScopes
              ).join(" "),
              device_code: deviceCode,
              grant_type: "urn:ietf:params:oauth:grant-type:device_code",
            }),
            signal,
          );
          await this.complete(provider, login, decodeTokens(response));
          return;
        } catch (error) {
          if (
            error instanceof ProviderError &&
            error.reason === "authorization_pending"
          )
            continue;
          if (error instanceof ProviderError && error.reason === "slow_down") {
            interval += 5;
            continue;
          }
          throw error;
        }
      }
      if (!signal.aborted)
        throw new SignInError(
          "Sign-in expired. Start sign-in again in stream3.",
        );
    } catch (error) {
      if (!signal.aborted) {
        this.cancel(provider);
        this.update(provider, {
          error: signInMessage(error),
        });
      }
    }
  }
  private async pollKick(provider: AccountCredentialKey, login: Login) {
    const signal = login.controller.signal;
    try {
      while (!signal.aborted && Date.now() < login.expiresAt) {
        await sleep(2000, undefined, { signal });
        const result = await this.api.broker(
          provider === "kick-bot" ? "bot/complete" : "complete",
          { ticket: login.state, role: credentialRole(provider) },
          signal,
        );
        if (
          decodeProvider(
            Schema.Struct({ pending: Schema.optional(Schema.Boolean) }),
            result,
          ).pending
        )
          continue;
        await this.complete(provider, login, decodeTokens(result));
        return;
      }
      if (!signal.aborted)
        throw new SignInError(
          "Sign-in expired. Start sign-in again in stream3.",
        );
    } catch (error) {
      if (!signal.aborted) {
        this.cancel(provider);
        this.update(provider, {
          error: signInMessage(error),
        });
      }
    }
  }
  async callback(url: URL, signal?: AbortSignal) {
    signal?.throwIfAborted();
    const provider = (["youtube", "youtube-bot"] as const).find(
      (key) => this.owner(key).login?.state === url.searchParams.get("state"),
    );
    const login = provider ? this.owner(provider).login : undefined;
    if (
      !provider ||
      !login ||
      login.consumed ||
      login.controller.signal.aborted ||
      login.expiresAt < Date.now() ||
      url.searchParams.get("state") !== login.state
    )
      throw new SignInError(
        "Sign-in link is invalid or expired. Start sign-in again in stream3.",
      );
    // Consume state before exchanging the code; parallel/replayed callbacks cannot redeem it twice.
    login.consumed = true;
    if (url.searchParams.has("error")) {
      this.cancel(provider);
      this.update(provider, {
        status: login.previousStatus,
        error: "Sign-in was declined. Try again when ready.",
      });
      return false;
    }
    const code = url.searchParams.get("code");
    if (!code || code.length > 8192) {
      this.cancel(provider);
      this.update(provider, {
        error: "Sign-in code is missing or invalid. Try again.",
      });
      throw new SignInError(
        "Sign-in code is missing or invalid. Start sign-in again in stream3.",
      );
    }
    // Keep an in-flight callback cancelable, while rejecting every further callback.
    const consumed = login;
    const cancel = () => {
      if (this.owner(provider).login === consumed) this.cancel(provider);
    };
    signal?.addEventListener("abort", cancel, { once: true });
    try {
      const response = await this.api.request(
        "https://oauth2.googleapis.com/token",
        formRequest({
          client_id: this.api.clientId("youtube"),
          grant_type: "authorization_code",
          code,
          code_verifier: login.verifier!,
          redirect_uri: `${this.options.origin}/oauth/callback/youtube`,
          ...(this.api.env.STREAM3_YOUTUBE_CLIENT_SECRET
            ? { client_secret: this.api.env.STREAM3_YOUTUBE_CLIENT_SECRET }
            : {}),
        }),
        login.controller.signal,
      );
      return await this.complete(provider, consumed, decodeTokens(response));
    } catch (error) {
      const message = signInMessage(error);
      if (!login.controller.signal.aborted) {
        this.cancel(provider);
        this.update(provider, {
          error: message,
        });
      }
      throw new SignInError(message);
    } finally {
      signal?.removeEventListener("abort", cancel);
    }
  }
  private async complete(
    provider: AccountCredentialKey,
    login: Login,
    tokens: Tokens,
  ) {
    const identity = await this.api.identity(
      credentialProvider(provider),
      tokens.accessToken,
      this.api.clientId(credentialProvider(provider)),
      login.controller.signal,
      credentialRole(provider),
    );
    if (
      this.stopping ||
      this.owner(provider).lifecycle === "disconnecting" ||
      login.controller.signal.aborted ||
      this.owner(provider).login !== login
    )
      return false;
    return this.exclusive(provider, async () => {
      if (
        this.stopping ||
        this.owner(provider).lifecycle === "disconnecting" ||
        login.controller.signal.aborted ||
        this.owner(provider).login !== login
      )
        return false;
      const session: AccountSession = {
        ...tokens,
        ...identity,
        provider: credentialProvider(provider),
        clientId: this.api.clientId(credentialProvider(provider)),
        connectedAt: Date.now(),
      };
      // A failed secure save must leave the previous account's live listener running.
      const previous = this.owner(provider).authorization.session;
      try {
        await this.vault.write(provider, session);
      } catch (error) {
        throw new SignInError(
          credentialMessage(
            error,
            "Your account could not be saved securely.",
            "Unlock your system keychain or credential store, then try signing in again.",
          ),
        );
      }
      const canceled = () =>
        this.stopping ||
        this.owner(provider).lifecycle === "disconnecting" ||
        login.controller.signal.aborted ||
        this.owner(provider).login !== login;
      const rollback = async () => {
        if (previous) await this.vault.write(provider, previous);
        else await this.vault.remove(provider);
      };
      if (canceled()) {
        await rollback();
        return false;
      }
      try {
        if (
          provider === "youtube" &&
          previous &&
          (previous.accountId !== session.accountId ||
            JSON.stringify([...previous.scopes].sort()) !==
              JSON.stringify([...session.scopes].sort()))
        )
          await this.youtubeBroadcastMonitor.retire(
            previous.accountId === session.accountId
              ? "grant-changed"
              : "account-changed",
          );
        await this.stopWorker(provider);
      } catch (error) {
        await rollback();
        throw error;
      }
      if (canceled()) {
        await rollback();
        if (
          previous &&
          !this.stopping &&
          !(this.owner(provider).lifecycle === "disconnecting")
        )
          await this.activate(provider);
        return false;
      }
      if (previous?.accountId !== session.accountId)
        this.owner(provider).videoId = undefined;
      if (provider === "youtube" && previous?.accountId !== session.accountId) {
        this.youtubeBroadcastMonitor.resetAccount();
      }
      this.owner(provider).authorization = {
        type: "authenticated",
        session: session,
      };
      this.owner(provider).login = undefined;
      login.controller.abort();
      this.owner(provider).validatedAt = Date.now();
      if (provider === "kick")
        this.retainKick("account.authenticated", session.accountId);
      if (provider === "twitch") {
        const profile = await this.loadConnectionProfile(session);
        if (!profile) return true;
        this.retainConnection("stream3.twitch.account.authenticated", profile);
      }
      if (provider === "twitch-bot")
        this.owner(provider).connectionIdentity = {
          state: { type: "validating" },
        };
      await this.activate(provider);
      return true;
    });
  }
  private source(
    session: AccountSession,
    enabled = true,
    videoId?: string,
  ): SourceConfig {
    return {
      id: session.provider,
      kind: session.provider,
      enabled,
      transport:
        session.provider === "youtube" &&
        (this.options.hooks.youtubeBroadcasts ||
          !videoId ||
          !this.owner("youtube").chatId)
          ? "push"
          : "poll",
      accountId: session.accountId,
      intervalMs: 60000,
      capabilities:
        session.provider === "twitch"
          ? [
              "channel",
              "viewers",
              ...(session.scopes.includes("moderator:read:followers")
                ? ["followers" as const]
                : []),
              ...(session.scopes.includes("channel:read:subscriptions")
                ? ["subscriptions" as const]
                : []),
            ]
          : session.provider === "youtube"
            ? ["channel", ...(videoId ? ["viewers" as const] : [])]
            : ["channel", "viewers", "subscriptions"],
      ...(videoId ? { resourceId: videoId } : {}),
    };
  }
  private async configure(
    session: AccountSession,
    enabled = true,
    videoId?: string,
  ) {
    await this.options.hooks.configure(
      this.source(
        session,
        enabled,
        session.provider === "youtube" &&
          this.youtubeTarget?.accountId === session.accountId
          ? this.youtubeTarget.broadcastId
          : (videoId ?? this.owner(session.provider).videoId),
      ),
      {
        accessToken: enabled ? session.accessToken : "",
        clientId: session.clientId,
      },
    );
  }
  private cancelConnectionProfile(provider: AccountCredentialKey) {
    const identity = this.owner(provider).connectionIdentity;
    if (identity?.state.type === "loading") identity.state.controller.abort();
    this.owner(provider).connectionIdentity = undefined;
  }
  private async loadConnectionProfile(
    session: AccountSession,
    restored?: ConnectionIdentity,
  ): Promise<TwitchConnectionProfile | undefined> {
    const owner = this.owner("twitch");
    if (restored && owner.connectionIdentity !== restored) return;
    if (!restored) this.cancelConnectionProfile("twitch");
    const controller = new AbortController();
    const identity: ConnectionIdentity = restored ?? {
      state: { type: "validating" },
    };
    identity.state = { type: "loading", controller };
    owner.connectionIdentity = identity;
    const credentials = {
      accountId: session.accountId,
      accessToken: session.accessToken,
      clientId: session.clientId,
    };
    const signal = AbortSignal.any([controller.signal, this.lifetime.signal]);
    const current = () =>
      !signal.aborted &&
      !this.stopping &&
      owner.lifecycle === "open" &&
      owner.connectionIdentity === identity &&
      owner.authorization.session?.accountId === credentials.accountId;
    let profile: TwitchConnectionProfile = {
      profile_status: "unavailable",
      broadcastUserId: credentials.accountId,
    };
    if (!current()) return;
    if (this.options.hooks.lifecycle) {
      try {
        const lookupSignal = AbortSignal.any([
          signal,
          AbortSignal.timeout(15000),
        ]);
        profile = await abortable(lookupSignal, () =>
          readTwitchConnectionProfile(
            credentials,
            lookupSignal,
            this.api.request,
          ),
        );
      } catch {
        // Optional profile enrichment never reverses a securely committed authentication.
      }
    }
    if (!current()) return;
    const snapshot = Object.freeze({ ...profile });
    identity.state = { type: "settled", profile: snapshot };
    return snapshot;
  }
  private retainConnection(
    event: TwitchConnectionEvent | TwitchBotEvent,
    profile: TwitchConnectionProfile,
    botId?: string,
  ) {
    const accountId = profile.broadcastUserId;
    const observedAt = Date.now();
    try {
      this.options.hooks.lifecycle?.({
        accountId,
        observedAt,
        input: {
          id: randomUUID(),
          type: "event",
          source: "twitch",
          event,
          userId: "",
          fields: {
            account_id: accountId,
            broadcaster_user_id: accountId,
            ...(botId ? { bot_user_id: botId } : {}),
            observed_at: new Date(observedAt).toISOString(),
            profile_status: profile.profile_status,
            broadcastUserId: profile.broadcastUserId,
            ...(profile.profile_status === "available"
              ? {
                  broadcastUser: profile.broadcastUser,
                  broadcastUserName: profile.broadcastUserName,
                  broadcastIsAffiliate: profile.broadcastIsAffiliate,
                  broadcastIsPartner: profile.broadcastIsPartner,
                }
              : {}),
          },
        },
      });
    } catch {
      this.options.hooks.operationalGap?.("invalid", accountId);
    }
  }
  private async whisperUserContext(
    input: AutomationInput,
    current: () => boolean,
    signal: AbortSignal,
  ): Promise<AutomationInput> {
    const facts = unavailableWhisperFacts();
    const accountId = input.fields.account_id;
    const userId = input.userId;
    if (typeof accountId !== "string")
      throw Error("Invalid captured Whisper account.");
    try {
      if (this.options.userGroups)
        Object.assign(
          facts,
          twitchUserGroupFacts(
            await this.options.userGroups.groupsForUser("twitch", userId),
          ),
        );
    } catch {
      /* Optional local metadata never discards the received message. */
    }
    if (current())
      markMissingTwitchUserPermissions(
        facts,
        this.owner("twitch").authorization.session?.scopes ?? [],
      );
    let required: readonly string[] | undefined;
    const snapshot = () => structuredClone(facts);
    const resolved = !current()
      ? snapshot()
      : await this.withAccountOperation({
          provider: "twitch",
          effect: "read",
          execute: async (_account, request) => {
            await readTwitchUserRelationships({
              accountId,
              userId,
              facts,
              current,
              scopes: () =>
                this.owner("twitch").authorization.session?.scopes ?? [],
              select: (scopes) => {
                required = scopes;
              },
              request,
            });
            return snapshot();
          },
          failure: () => snapshot(),
          signal,
          expectedReadStatus: 200,
          capturedCurrent: () =>
            current() &&
            (!required ||
              required.some((scope) =>
                this.owner("twitch").authorization.session?.scopes.includes(
                  scope,
                ),
              )),
        }).catch(() => snapshot());
    return {
      ...input,
      fields: {
        ...input.fields,
        user_groups_status: resolved.user_groups_status,
        moderator_status: resolved.moderator_status,
        vip_status: resolved.vip_status,
        subscription_status: resolved.subscription_status,
        ...(resolved.userGroups !== undefined
          ? { userGroups: resolved.userGroups }
          : {}),
        ...(resolved.isModerator !== undefined
          ? { isModerator: resolved.isModerator }
          : {}),
        ...(resolved.isVip !== undefined ? { isVip: resolved.isVip } : {}),
        ...(resolved.isSubscribed !== undefined
          ? { isSubscribed: resolved.isSubscribed }
          : {}),
        ...(resolved.subscriptionTier !== undefined
          ? { subscriptionTier: resolved.subscriptionTier }
          : {}),
      },
    };
  }
  private receiveWhisper(
    observation: TwitchOperationalObservation,
    provider: "twitch" | "twitch-bot",
    signal: AbortSignal,
    identity: AccountOwner["connectionIdentity"],
    revision: number,
  ): Promise<void> {
    const source = this.owner(provider),
      streamer = this.owner("twitch"),
      bot = this.owner("twitch-bot");
    const recipient = observation.input.fields.to_user_id;
    if (typeof recipient !== "string" || !identity)
      return Promise.reject(Error("Invalid Whisper recipient authority."));
    const hasGrant = (key: "twitch" | "twitch-bot") =>
      ["user:read:whispers", "user:manage:whispers"].some((scope) =>
        this.owner(key).authorization.session?.scopes.includes(scope),
      );
    const physicalCurrent = () =>
      !this.stopping &&
      !signal.aborted &&
      source.lifecycle === "open" &&
      source.connectionIdentity === identity &&
      source.chatBindingRevision === revision &&
      source.authorization.session?.accountId === recipient &&
      observation.accountId === recipient;
    if (!physicalCurrent())
      return Promise.reject(Error("Whisper observation authority changed."));
    const streamerIdentity = streamer.connectionIdentity;
    const streamerId = streamer.authorization.session?.accountId;
    const streamerCurrent = () =>
      streamer.lifecycle === "open" &&
      streamer.connectionIdentity === streamerIdentity &&
      streamer.authorization.session?.accountId === streamerId;
    if (
      !streamerId ||
      streamerIdentity?.state.type !== "settled" ||
      !streamerCurrent()
    )
      return Promise.reject(
        Error("Whisper broadcaster binding is unavailable."),
      );
    const normal =
      provider === "twitch" && recipient === streamerId && hasGrant("twitch");
    const botIdentity = bot.connectionIdentity;
    const botEligible =
      bot.lifecycle === "open" &&
      !!botIdentity &&
      bot.authorization.session?.accountId === recipient &&
      hasGrant("twitch-bot") &&
      (provider === "twitch-bot" ||
        bot.authorization.session.clientId ===
          source.authorization.session?.clientId);
    if (!normal && !botEligible) return Promise.resolve();
    const profile = streamerIdentity.state.profile;
    const fields = {
      ...observation.input.fields,
      account_id: streamerId,
      broadcaster_user_id: streamerId,
      profile_status: profile.profile_status,
      broadcastUserId: profile.broadcastUserId,
      ...(profile.profile_status === "available"
        ? {
            broadcastUser: profile.broadcastUser,
            broadcastUserName: profile.broadcastUserName,
            broadcastIsAffiliate: profile.broadcastIsAffiliate,
            broadcastIsPartner: profile.broadcastIsPartner,
          }
        : {}),
    };
    const routes: AutomationInput[] = [];
    if (normal) routes.push({ ...observation.input, fields });
    if (botEligible)
      routes.push({
        ...observation.input,
        id: twitchBotWhisperInputId(
          observation.input.id,
          streamerId,
          recipient,
        ),
        event: "stream3.twitch.bot.whisper.received",
        fields: {
          ...fields,
          bot_user_id: recipient,
          recipient_account_id: recipient,
        },
      });
    const captured = structuredClone(routes);
    const contextCurrent = () =>
      physicalCurrent() &&
      streamerCurrent() &&
      (!botEligible || bot.connectionIdentity === botIdentity);
    return this.options.hooks.operational!(observation, {
      kind: "whisper",
      routes: captured,
      isCurrent: physicalCurrent,
      enrich: async (operation) => {
        const enriched = await this.whisperUserContext(
          captured[0]!,
          contextCurrent,
          operation ? AbortSignal.any([operation, signal]) : signal,
        );
        const keys = [
          "user_groups_status",
          "moderator_status",
          "vip_status",
          "subscription_status",
          "userGroups",
          "isModerator",
          "isVip",
          "isSubscribed",
          "subscriptionTier",
        ];
        const facts = Object.fromEntries(
          keys.flatMap((key) =>
            enriched.fields[key] === undefined
              ? []
              : [[key, enriched.fields[key]]],
          ),
        );
        return captured.map((route) => ({
          ...route,
          fields: { ...route.fields, ...facts },
        }));
      },
    });
  }
  private async activateBot() {
    const owner = this.owner("twitch-bot");
    const identity = owner.connectionIdentity;
    const session = owner.authorization.session;
    await this.stopWorker("twitch-bot");
    if (
      !session ||
      this.stopping ||
      owner.lifecycle !== "open" ||
      owner.connectionIdentity !== identity ||
      owner.authorization.session?.accountId !== session.accountId
    )
      return;
    if (owner.login) owner.login.previousStatus = "connected";
    this.update("twitch-bot", {
      status: owner.login ? "authorizing" : "connected",
      accountId: session.accountId,
      displayName: session.displayName,
      connectedAt: session.connectedAt,
      scopes: session.scopes,
      error: null,
      events: "offline",
      eventError: null,
      whisperEvents: { status: "offline", error: null },
    });
    this.schedule("twitch-bot");
    if (this.options.runEvents === false) return;
    const streamer = this.owner("twitch");
    const streamerSession = streamer.authorization.session;
    const streamerIdentity = streamer.connectionIdentity;
    if (
      !streamerSession ||
      streamerIdentity?.state.type !== "settled" ||
      !["connected", "authorizing"].includes(streamer.connection.status)
    ) {
      this.update("twitch-bot", {
        events: "degraded",
        eventError:
          "Connect the broadcaster account to observe bot chat readiness.",
        whisperEvents: {
          status: "unavailable",
          error: "Connect the broadcaster account to receive bot Whispers.",
        },
      });
      return;
    }
    const profile = structuredClone(streamerIdentity.state.profile);
    const revision = owner.chatBindingRevision;
    this.bot.activate({
      initialSession: session,
      broadcaster: streamerSession,
      isCurrent: () =>
        !this.stopping &&
        owner.lifecycle === "open" &&
        owner.connectionIdentity === identity &&
        owner.chatBindingRevision === revision &&
        owner.authorization.session?.accountId === session.accountId &&
        streamer.lifecycle === "open" &&
        streamer.connectionIdentity === streamerIdentity &&
        streamer.authorization.session?.accountId === streamerSession.accountId,
      session: () => owner.authorization.session,
      update: (state) => this.update("twitch-bot", state),
      readiness: (ready) =>
        this.retainConnection(
          ready
            ? "stream3.twitch.bot.chat.connected"
            : "stream3.twitch.bot.chat.disconnected",
          profile,
          session.accountId,
        ),
      refresh: (force) => this.refresh("twitch-bot", force),
      request: (url, init, signal, observer) =>
        this.authenticated("twitch-bot", url, init, signal, observer),
      operational: (event, signal) =>
        this.receiveWhisper(event, "twitch-bot", signal, identity, revision),
      events: this.options.twitchEventStream ?? twitchEvents,
      eventDemand: this.options.hooks.eventDemand,
    });
  }
  private async activate(provider: AccountCredentialKey, youtubeChecks = 1) {
    this.reads.invalidate(providerDataOrigins[credentialProvider(provider)]);
    if (provider === "twitch-bot") return this.activateBot();
    if (provider === "kick-bot" || provider === "youtube-bot") {
      const session = this.owner(provider).authorization.session!;
      const login = this.owner(provider).login;
      if (login) login.previousStatus = "connected";
      this.update(provider, {
        status: login ? "authorizing" : "connected",
        error: null,
        accountId: session.accountId,
        displayName: session.displayName,
        connectedAt: session.connectedAt,
        scopes: session.scopes,
        events: "offline",
        eventError: null,
      });
      this.schedule(provider);
      return;
    }
    const generation = this.owner(provider).generation;
    const incarnation = this.owner(provider).connectionIdentity;
    const session = this.owner(provider).authorization.session!;
    if (this.owner(provider).connection.accountId !== session.accountId)
      this.options.hooks.resetChat?.(provider);
    await this.configure(session);
    if (
      this.stopping ||
      (provider === "twitch"
        ? this.owner(provider).connectionIdentity !== incarnation ||
          this.owner(provider).authorization.session?.accountId !==
            session.accountId
        : generation !== this.owner(provider).generation) ||
      this.owner(provider).lifecycle !== "open"
    )
      return;
    const pendingLogin =
      provider === "twitch" ? this.owner(provider).login : undefined;
    if (pendingLogin) pendingLogin.previousStatus = "connected";
    this.owner(provider).chatBindingRevision++;
    this.update(provider, {
      status: pendingLogin ? "authorizing" : "connected",
      error: null,
      accountId: session.accountId,
      displayName: session.displayName,
      connectedAt: session.connectedAt,
      scopes: session.scopes,
    });
    this.schedule(provider);
    if (provider === "kick") this.options.hooks.relayAccount(session.accountId);
    if (
      provider === "youtube" &&
      this.options.hooks.youtubeBroadcasts &&
      this.options.runEvents !== false &&
      this.youtubeBroadcastMonitor.undiscovered
    )
      Queue.offerUnsafe(this.wakeups.get("youtube")!, 0);
    if (this.options.runEvents === false || this.stopping) return;
    if (
      provider === "youtube" &&
      !youtubeSupportReadScopes.some((scope) => session.scopes.includes(scope))
    ) {
      this.youtubeIntake.waitForAccess();
      return;
    }
    const controller = new AbortController();
    const signal = controller.signal;
    const chatScopes = JSON.stringify([...session.scopes].sort());
    const youtubeSupportIncarnation =
      provider === "youtube" ? randomUUID() : undefined;
    const youtubeSupportAccountId = session.accountId;
    const youtubeSupportStartedAt = Date.now();
    const youtubeSupportTarget = this.youtubeTarget;
    const youtubeSupportTargetId = youtubeSupportTarget?.broadcastId;
    const youtubeSupportTargetAccountId = youtubeSupportTarget?.accountId;
    const chatBindingRevision = this.owner(provider).chatBindingRevision;
    const youtubeSupportCurrent = () => {
      const owner = this.owner("youtube");
      return (
        provider === "youtube" &&
        !signal.aborted &&
        !this.stopping &&
        owner.lifecycle === "open" &&
        owner.chatBindingRevision === chatBindingRevision &&
        ["connected", "authorizing"].includes(owner.connection.status) &&
        owner.authorization.session?.accountId === youtubeSupportAccountId &&
        this.youtubeTarget === youtubeSupportTarget &&
        (!youtubeSupportTarget ||
          (youtubeSupportTarget.accountId === youtubeSupportTargetAccountId &&
            youtubeSupportTarget.broadcastId === youtubeSupportTargetId)) &&
        JSON.stringify(
          [...(owner.authorization.session?.scopes ?? [])].sort(),
        ) === chatScopes &&
        youtubeSupportReadScopes.some((scope) =>
          owner.authorization.session?.scopes.includes(scope),
        )
      );
    };

    const identity = this.owner(provider).connectionIdentity;
    const connectionProfile: TwitchConnectionProfile =
      identity?.state.type === "settled"
        ? identity.state.profile
        : { profile_status: "unavailable", broadcastUserId: session.accountId };
    const chatContextCurrent = () =>
      !signal.aborted &&
      !this.stopping &&
      this.owner("twitch").lifecycle === "open" &&
      this.owner("twitch").connectionIdentity === identity &&
      this.owner("twitch").chatBindingRevision === chatBindingRevision &&
      this.owner("twitch").authorization.session?.accountId ===
        session.accountId &&
      JSON.stringify(
        [...(this.owner("twitch").authorization.session?.scopes ?? [])].sort(),
      ) === chatScopes;
    const chatContext =
      provider === "twitch"
        ? makeTwitchChatContext({
            accountId: session.accountId,
            isCurrent: chatContextCurrent,
            ownSender: (id) =>
              id === session.accountId ||
              id === this.owner("twitch-bot").authorization.session?.accountId,
            readShared: () =>
              this.withAccountOperation({
                provider: "twitch",
                effect: "read",
                execute: (account, request, check) =>
                  enrichTwitchHypeTrain(account.accountId!, request, check),
                failure: (_state, error) => {
                  throw error;
                },
                signal,
                expectedReadStatus: 200,
                capturedCurrent: chatContextCurrent,
              }),
          })
        : undefined;
    if (chatContext) {
      this.twitchChatContext = chatContext;
      signal.addEventListener(
        "abort",
        () => {
          chatContext.close();
          if (this.twitchChatContext === chatContext)
            this.twitchChatContext = undefined;
        },
        { once: true },
      );
    }
    const chatContextSnapshots = new WeakMap<
      object,
      ReturnType<NonNullable<typeof chatContext>["capture"]>
    >();
    const chatSourceDemand = () =>
      provider === "twitch" &&
      !!this.options.hooks.eventDemand &&
      twitchChatSourceDemand(this.options.hooks.eventDemand, session.accountId);
    let durableChat = chatSourceDemand();
    const needsChatContext = () => {
      const selected = this.options.hooks.eventDemand?.events(
        "twitch",
        session.accountId,
      );
      return (
        provider === "twitch" &&
        (selected?.type === "all" ||
          (selected?.type === "events" &&
            (selected.events.has("") ||
              selected.events.has("stream3.twitch.chat.message"))))
      );
    };
    let chatMetadataWanted = needsChatContext();
    let pyramidIntake: ReturnType<typeof makeTwitchPyramidIntake> | undefined;
    let notificationMetadata:
      | ReturnType<typeof makeTwitchIrcMetadata>
      | undefined;
    let eventsubReady = false,
      chatReady = false;
    const connection = (event: TwitchConnectionEvent) => {
      switch (event) {
        case "stream3.twitch.eventsub.connected":
          if (eventsubReady) return;
          eventsubReady = true;
          break;
        case "stream3.twitch.eventsub.disconnected":
          if (!eventsubReady) return;
          eventsubReady = false;
          chatContext?.invalidateShared();
          break;
        case "stream3.twitch.chat.connected":
          if (chatReady) return;
          chatReady = true;
          pyramidIntake?.connection(true);
          break;
        case "stream3.twitch.chat.disconnected":
          if (!chatReady) return;
          chatReady = false;
          pyramidIntake?.connection(false);
          break;
        case "stream3.twitch.account.authenticated":
          return;
      }
      this.retainConnection(event, connectionProfile);
    };
    const stopConnection = () => {
      connection("stream3.twitch.chat.disconnected");
      connection("stream3.twitch.eventsub.disconnected");
    };
    const hooks: EventHooks = {
      ...(provider === "twitch"
        ? {
            subscriptionDiagnostics: (
              read: () => Promise<TwitchSubscriptionInventory>,
            ) => {
              if (signal.aborted) return () => {};
              this.twitchSubscriptionReader = read;
              return () => {
                if (this.twitchSubscriptionReader === read)
                  this.twitchSubscriptionReader = undefined;
              };
            },
          }
        : {}),
      ...(provider === "youtube" && youtubeSupportIncarnation
        ? {
            youtubeSupport: {
              accountId: youtubeSupportAccountId,
              incarnation: youtubeSupportIncarnation,
              startedAt: youtubeSupportStartedAt,
              isCurrent: youtubeSupportCurrent,
            },
          }
        : {}),
      ...(this.options.hooks.eventDemand
        ? {
            demand: {
              current: () => {
                const demand = this.options.hooks.eventDemand!;
                if (provider !== "youtube") {
                  durableChat = chatSourceDemand();
                  chatMetadataWanted = needsChatContext();
                  return twitchDemand(demand, session.accountId);
                }
                const selection = demand.events("youtube", session.accountId);
                return selection.type === "all"
                  ? new Set([youtubeChatMessageEvent, youtubePresenceEvent])
                  : selection.events;
              },
              subscribe: (listener) =>
                this.options.hooks.eventDemand!.subscribe(() => {
                  durableChat = chatSourceDemand();
                  chatMetadataWanted = needsChatContext();
                  listener();
                }),
            },
          }
        : {}),
      ...(provider === "twitch"
        ? {
            durableChat: () => durableChat,
            pyramid: (receivedAt, epoch) =>
              pyramidIntake?.capture(receivedAt, epoch),
            notificationMetadata: (target, deadlineMono) =>
              notificationMetadata?.capture(target, deadlineMono) ??
              Promise.resolve({ status: "unavailable" as const }),
            whisperScopes: () =>
              signal.aborted
                ? []
                : [
                    ...(this.owner("twitch").authorization.session?.scopes ??
                      []),
                    ...this.bot.whisperScopes(),
                  ],
            botWhisper: (control: TwitchBotWhisperControl) =>
              this.bot.bindWhisper(control),
            botChat: (control: TwitchBotChatControl) =>
              this.bot.bindChat(control),
          }
        : {}),
      connection: (event) => {
        if (
          provider !== "twitch" ||
          signal.aborted ||
          this.owner(provider).chatBindingRevision !== chatBindingRevision ||
          this.owner(provider).authorization.session?.accountId !==
            session.accountId
        )
          return;
        connection(event);
      },
      ...(this.options.hooks.operational
        ? {
            operational: (observation) => {
              if (observation.input.event !== "user.whisper.message")
                return this.options.hooks.operational!(observation);
              return this.receiveWhisper(
                observation,
                "twitch",
                signal,
                identity,
                chatBindingRevision,
              );
            },
            operationalGap: (reason, accountId) => {
              // The socket owner also reports validated buffered loss during abort.
              this.options.hooks.operationalGap?.(reason, accountId);
            },
          }
        : {}),
      session: (force) =>
        abortable(signal, () => this.refresh(provider, force)),
      request: (url, init = {}, response) =>
        this.authenticated(
          provider,
          url,
          init,
          signal,
          response ? { dispatch: () => {}, response } : undefined,
        ),
      ingest: async (event, binding) => {
        if (
          isYoutubeSupportType(event.type) ||
          isYoutubeMembershipType(event.type) ||
          isYoutubeModeType(event.type) ||
          event.type === "giftEvent" ||
          event.type === "pollEvent" ||
          event.type === "userBannedEvent" ||
          event.type === "tombstone" ||
          event.type === "messageDeletedEvent"
        ) {
          if (
            provider !== "youtube" ||
            !binding ||
            binding.kind !== "youtubeSupport"
          )
            throw new Error(
              "YouTube support delivery requires authenticated captured authority.",
            );
          const selected = binding;
          const isCurrent = () => {
            const owner = this.owner("youtube");
            return (
              youtubeSupportCurrent() &&
              selected.accountId === youtubeSupportAccountId &&
              (this.youtubeIntake.accepts(binding) ||
                (selected.incarnation === youtubeSupportIncarnation &&
                  selected.workerStartedAt === youtubeSupportStartedAt &&
                  owner.videoId === selected.videoId &&
                  owner.chatId === selected.liveChatId &&
                  (!youtubeSupportTarget ||
                    (youtubeSupportTargetAccountId === selected.accountId &&
                      youtubeSupportTargetId === selected.videoId)))) &&
              selected.isCurrent()
            );
          };
          if (
            event.sourceId !== "youtube" ||
            (!this.youtubeIntake.recognizes(binding) && !isCurrent())
          )
            throw new Error(
              "YouTube support account, grant or broadcast changed before admission.",
            );
          return this.options.hooks.event(
            event,
            captureYoutubeAuthority(
              event,
              selected,
              !this.youtubeIntake.recognizes(binding),
              isCurrent,
            ),
          );
        }
        if (binding?.kind === "youtubeSupport")
          throw new Error("Invalid YouTube support event type or provider.");
        if (
          signal.aborted &&
          !(binding?.kind === "chat" && binding.youtube) &&
          binding?.kind !== "subscription"
        )
          return;
        if (!binding) return this.options.hooks.event(event);
        const youtubeContext =
          binding.kind === "chat" && binding.youtube
            ? Object.freeze({ ...binding.youtube })
            : undefined;
        if (
          youtubeContext &&
          (provider !== "youtube" ||
            event.sourceId !== "youtube" ||
            event.type !== "textMessageEvent" ||
            (!this.youtubeIntake.recognizes(binding) &&
              (youtubeContext.incarnation !== youtubeSupportIncarnation ||
                youtubeContext.workerStartedAt !== youtubeSupportStartedAt)) ||
            (youtubeContext.sourceStartedAt !== undefined &&
              (!Number.isSafeInteger(youtubeContext.sourceStartedAt) ||
                youtubeContext.sourceStartedAt <
                  youtubeContext.workerStartedAt)) ||
            (youtubeContext.historyStartedAt !== undefined &&
              (!Number.isSafeInteger(youtubeContext.historyStartedAt) ||
                youtubeContext.historyStartedAt <
                  youtubeContext.workerStartedAt)) ||
            typeof youtubeContext.videoId !== "string" ||
            !youtubeContext.videoId)
        )
          throw Error(
            "YouTube chat source requires its captured primary account worker.",
          );
        const youtubeCurrent = () =>
          !!youtubeContext &&
          youtubeSupportCurrent() &&
          (this.youtubeIntake.accepts(binding) ||
            (this.owner("youtube").videoId === youtubeContext.videoId &&
              this.owner("youtube").chatId === binding.channelId)) &&
          binding.accountId === youtubeSupportAccountId &&
          binding.isCurrent();
        const isCurrent = () => {
          const owner = this.owner(provider);
          return (
            !signal.aborted &&
            !this.stopping &&
            owner.lifecycle === "open" &&
            owner.chatBindingRevision === chatBindingRevision &&
            owner.authorization.session?.accountId === session.accountId &&
            binding.accountId === session.accountId &&
            JSON.stringify(
              [...(owner.authorization.session?.scopes ?? [])].sort(),
            ) === chatScopes &&
            binding.isCurrent() &&
            (binding.kind !== "cheerRaid" ||
              event.type === "channel.raid" ||
              (event.type === "channel.cheer" &&
                owner.authorization.session.scopes.includes("bits:read"))) &&
            ["connected", "authorizing"].includes(owner.connection.status) &&
            (binding.kind !== "chat"
              ? provider === "twitch" &&
                binding.channelId === session.accountId &&
                (twitchCapturedEventScopes[binding.kind].length === 0 ||
                  twitchCapturedEventScopes[binding.kind].some((scope) =>
                    owner.authorization.session!.scopes.includes(scope),
                  ))
              : (provider !== "youtube" ||
                  (youtubeContext
                    ? youtubeCurrent()
                    : owner.chatId === binding.channelId)) &&
                (provider !== "twitch" ||
                  owner.authorization.session.scopes.includes(
                    "user:read:chat",
                  )))
          );
        };
        // Captured native origins and notifications may reconcile accepted receipts after retirement.
        // New admissions and display still use the dynamic fences forwarded below.
        if (
          !youtubeContext &&
          binding.kind !== "subscription" &&
          binding.kind !== "chatNotification" &&
          !isCurrent()
        )
          throw new Error("Event account changed before admission.");
        if (binding.kind === "channelLifecycle") {
          const descriptor = alertProviderEvents.find(
            (value) => value.platform === "twitch" && value.type === event.type,
          );
          const lifecycleCurrent = () =>
            isCurrent() &&
            descriptor !== undefined &&
            alertProviderEventAuthorized(
              descriptor,
              this.owner(provider).authorization.session?.scopes ?? [],
            );
          if (!lifecycleCurrent())
            throw new Error(
              "Twitch lifecycle event permission is unavailable.",
            );
          const enrich = (activity: Activity, operation?: AbortSignal) => {
            const selected = structuredClone(activity);
            if (
              selected.channelId !== session.accountId ||
              selected.providerType !== event.type
            )
              throw new Error("Invalid Twitch lifecycle enrichment identity.");
            if (
              selected.type !== "stream_online" &&
              selected.type !== "channel_update"
            )
              return Promise.resolve({});
            return this.withAccountOperation({
              provider: "twitch",
              effect: "read",
              execute: (account, request, check) =>
                enrichTwitchChannelLifecycle(
                  selected,
                  account.accountId!,
                  request,
                  check,
                ),
              failure: (_state, error) => {
                throw error instanceof TwitchChannelLifecycleError
                  ? error
                  : new TwitchChannelLifecycleError(
                      "failure",
                      "Twitch lifecycle metadata is unavailable. Check the connection and provider status.",
                    );
              },
              signal: operation ? AbortSignal.any([operation, signal]) : signal,
              expectedReadStatus: 200,
              capturedCurrent: lifecycleCurrent,
            });
          };
          return this.options.hooks.event(event, {
            kind: "channelLifecycle",
            provider: "twitch",
            accountId: session.accountId,
            channelId: binding.channelId,
            epoch: binding.epoch,
            isCurrent: lifecycleCurrent,
            enrich,
          });
        }
        if (binding.kind === "hypeTrain") {
          const enrich = (operation?: AbortSignal) =>
            this.withAccountOperation({
              provider: "twitch",
              effect: "read",
              execute: (account, request, check) =>
                enrichTwitchHypeTrain(account.accountId!, request, check),
              failure: (_state, error) => {
                throw error instanceof TwitchHypeTrainError
                  ? error
                  : new TwitchHypeTrainError(
                      "failure",
                      "Hype Train shared-session observation is unavailable. Check Twitch connection and provider status.",
                    );
              },
              signal: operation ? AbortSignal.any([operation, signal]) : signal,
              expectedReadStatus: 200,
              requiredScopes: ["channel:read:hype_train"],
              capturedCurrent: isCurrent,
            });
          return this.options.hooks.event(event, {
            kind: "hypeTrain",
            provider: "twitch",
            accountId: session.accountId,
            channelId: binding.channelId,
            isCurrent,
            enrich,
          });
        }
        if (binding.kind === "channelCoordination") {
          try {
            if (event.type === "channel.moderate") {
              const descriptor = twitchOperationalDescriptors.find(
                (value) => value.type === "channel.moderate",
              )!;
              if (
                !descriptor.authorization.every((group) =>
                  group.some((scope) =>
                    this.owner("twitch").authorization.session!.scopes.includes(
                      scope,
                    ),
                  ),
                )
              )
                throw new TwitchChannelCoordinationError(
                  "failure",
                  "Observed raid commands require Twitch moderation event permissions. Reconnect Twitch in Connections.",
                );
            }
            const selected = projectTwitchChannelCoordination(
              event.type,
              event.payload,
            );
            chatContext?.observeShared(
              event.type,
              event.payload,
              event.observedAt,
            );
            const enrich = (operation?: AbortSignal) =>
              this.withAccountOperation({
                provider: "twitch",
                effect: "read",
                execute: (account, request, check) =>
                  enrichTwitchChannelCoordination(
                    account,
                    selected,
                    request,
                    check,
                  ),
                failure: (_state, error) => {
                  throw error instanceof TwitchChannelCoordinationError
                    ? error
                    : new TwitchChannelCoordinationError(
                        "failure",
                        "Twitch coordination enrichment is unavailable. Check connection, permissions and provider status.",
                      );
                },
                signal: operation
                  ? AbortSignal.any([operation, signal])
                  : signal,
                expectedReadStatus: 200,
                capturedCurrent: isCurrent,
              });
            if (!isCurrent())
              throw Error("Coordination account changed before admission.");
            return await this.options.hooks.event(event, {
              kind: "channelCoordination",
              provider: "twitch",
              accountId: session.accountId,
              channelId: binding.channelId,
              isCurrent,
              projection: selected,
              enrich,
            });
          } catch (error) {
            this.options.hooks.operationalGap?.("invalid", session.accountId);
            this.update(provider, {
              events: "degraded",
              eventError:
                error instanceof TwitchChannelCoordinationError
                  ? error.message
                  : "Twitch coordination event could not be admitted. Check the connection and event gap.",
            });
            throw error;
          }
        }
        if (binding.kind === "chatSettings")
          return this.options.hooks.event(event, {
            kind: "chatSettings",
            epoch: binding.epoch,
            provider: "twitch",
            accountId: session.accountId,
            channelId: binding.channelId,
            isCurrent,
          });
        if (binding.kind === "chatNotification")
          return this.options.hooks.event(event, {
            kind: "chatNotification",
            provider: "twitch",
            accountId: session.accountId,
            channelId: binding.channelId,
            ...(binding.capture ? { capture: binding.capture } : {}),
            isCurrent,
          });
        if (binding.kind === "subscription") {
          if (
            provider !== "twitch" ||
            event.sourceId !== "twitch" ||
            event.type !== "channel.subscribe" ||
            binding.accountId !== session.accountId ||
            binding.channelId !== session.accountId ||
            binding.messageId !== event.id ||
            binding.projection.observation.accountId !== session.accountId ||
            binding.messageTimestamp !==
              binding.projection.observation.messageTimestamp ||
            Date.parse(binding.messageTimestamp) !== event.observedAt
          )
            throw Error(
              "Twitch subscriber observation does not match its captured primary account.",
            );
          return this.options.hooks.event(event, {
            kind: "subscription",
            provider: "twitch",
            accountId: session.accountId,
            channelId: binding.channelId,
            projection: binding.projection,
            profile: structuredClone(connectionProfile),
            messageId: binding.messageId,
            messageTimestamp: binding.messageTimestamp,
            isCurrent,
          });
        }
        if (binding.kind === "reward")
          return this.options.hooks.event(event, {
            kind: "reward",
            provider: "twitch",
            accountId: session.accountId,
            channelId: binding.channelId,
            isCurrent,
            enrich: async (rewardId, userId, operation) => {
              const result: {
                settings?: Awaited<
                  ReturnType<typeof readTwitchRewardRedemptionFacts>
                >;
                settingsObservedAt?: number;
                subscription_status:
                  | "available"
                  | "missing-permission"
                  | "unavailable";
                isSubscribed?: boolean;
              } = { subscription_status: "missing-permission" };
              // No optional provider work for activity/metrics-only intake. Source
              // consumers (including SDK/webhooks) demand the complete event facts.
              if (
                this.options.hooks.eventDemand &&
                !hasEventDemand(
                  this.options.hooks.eventDemand,
                  "twitch",
                  session.accountId,
                  ["reward", event.type],
                )
              )
                return { subscription_status: "unavailable" as const };
              if (!isCurrent())
                return { subscription_status: "unavailable" as const };
              await Promise.all([
                (async () => {
                  try {
                    result.settings = await this.withAccountOperation({
                      provider: "twitch",
                      effect: "read",
                      execute: (account, request, check) =>
                        readTwitchRewardRedemptionFacts(
                          account,
                          rewardId,
                          request,
                          check,
                        ),
                      failure: (_state, error) => {
                        throw error;
                      },
                      signal: operation
                        ? AbortSignal.any([operation, signal])
                        : signal,
                      expectedReadStatus: 200,
                      requiredScopes: [
                        "channel:read:redemptions",
                        "channel:manage:redemptions",
                      ],
                      capturedCurrent: isCurrent,
                    });
                    result.settingsObservedAt = Date.now();
                  } catch {
                    /* Optional lookup never fabricates redemption-time settings. */
                  }
                })(),
                (async () => {
                  if (session.scopes.includes("channel:read:subscriptions")) {
                    result.subscription_status = "unavailable";
                    try {
                      result.isSubscribed = await this.withAccountOperation({
                        provider: "twitch",
                        effect: "read",
                        execute: async (account, request, check) => {
                          const value = await request(
                            `https://api.twitch.tv/helix/subscriptions?${new URLSearchParams({ broadcaster_id: account.accountId!, user_id: userId, first: "1" })}`,
                          );
                          check();
                          const rows = Schema.decodeUnknownSync(
                            Schema.Struct({
                              data: Schema.Array(
                                Schema.Struct({
                                  user_id: Schema.String,
                                  broadcaster_id: Schema.String,
                                }),
                              ).check(Schema.isMaxLength(1)),
                            }),
                          )(value).data;
                          if (
                            rows.some(
                              (row) =>
                                row.user_id !== userId ||
                                row.broadcaster_id !== account.accountId,
                            )
                          )
                            throw Error("Subscription identity mismatch.");
                          return rows.length === 1;
                        },
                        failure: (_state, error) => {
                          throw error;
                        },
                        signal: operation
                          ? AbortSignal.any([operation, signal])
                          : signal,
                        expectedReadStatus: 200,
                        requiredScopes: ["channel:read:subscriptions"],
                        capturedCurrent: isCurrent,
                      });
                      result.subscription_status = "available";
                    } catch {
                      /* Fail closed for subscriber-only local routing. */
                    }
                  }
                })(),
              ]);
              return result;
            },
          });
        if (binding.kind !== "chat")
          return this.options.hooks.event(event, {
            kind: binding.kind,
            provider: "twitch",
            accountId: session.accountId,
            channelId: binding.channelId,
            isCurrent,
          });
        return this.options.hooks.event(event, {
          kind: "chat",
          ...(provider === "twitch"
            ? {
                twitch: {
                  profile: structuredClone(connectionProfile),
                  ...(binding.capture && chatMetadataWanted
                    ? { capture: binding.capture }
                    : {}),
                  ...(chatContext && chatMetadataWanted
                    ? {
                        context: (
                          origin: Parameters<typeof chatContext.capture>[0],
                        ) => {
                          let snapshot = chatContextSnapshots.get(binding);
                          if (!snapshot) {
                            snapshot = chatContext.capture(
                              origin,
                              (binding.receivedAt ?? performance.now()) + 250,
                            );
                            chatContextSnapshots.set(binding, snapshot);
                          }
                          return snapshot;
                        },
                      }
                    : {}),
                  ...(binding.pyramid ? { pyramid: binding.pyramid } : {}),
                  report: (error: string | null) => {
                    if (error && isCurrent()) pyramidIntake?.invalidate();
                    if (isCurrent())
                      this.update("twitch", { chatSourceError: error });
                  },
                },
              }
            : {}),
          ...(youtubeContext
            ? {
                youtube: {
                  ...youtubeContext,
                  display: !this.youtubeIntake.recognizes(binding),
                  isCurrent: youtubeCurrent,
                  isSourceCurrent: () =>
                    youtubeContext.sourceStartedAt !== undefined &&
                    youtubeContext.isSourceCurrent?.() === true,
                  isHistoryCurrent: () =>
                    youtubeContext.historyStartedAt !== undefined &&
                    youtubeContext.isHistoryCurrent?.() === true,
                },
              }
            : {}),
          authority: {
            provider,
            accountId: session.accountId,
            channelId: binding.channelId,
            isCurrent,
          },
        });
      },
      health: (events, eventError) => {
        if (signal.aborted) return;
        if (events !== "listening") chatContext?.invalidateShared();
        if (provider === "kick") {
          this.kickHealth = { events, eventError: eventError ?? null };
          this.relayStatus(this.relayOnline);
        } else
          this.update(provider, { events, eventError: eventError ?? null });
      },
      video: async (id, chatId) => {
        if (signal.aborted) return;
        const previous = this.owner(provider).videoId;
        const previousChat = this.owner(provider).chatId;
        this.owner(provider).chatId = chatId;
        if (id) this.owner(provider).videoId = id;
        else this.owner(provider).videoId = undefined;
        if (previous !== id || previousChat !== chatId) {
          this.options.hooks.resetChat?.(provider);
          await this.configure(
            this.owner(provider).authorization.session!,
            true,
            id,
          );
          if (provider === "youtube")
            await this.youtubeIntake.refreshMonitored();
        }
      },
    };
    if (
      provider === "twitch" &&
      this.options.twitchPyramids &&
      this.options.hooks.eventDemand
    ) {
      const isCurrent = () =>
        !signal.aborted &&
        !this.stopping &&
        this.owner("twitch").lifecycle === "open" &&
        this.owner("twitch").connectionIdentity === identity &&
        this.owner("twitch").chatBindingRevision === chatBindingRevision &&
        this.owner("twitch").authorization.session?.accountId ===
          session.accountId &&
        JSON.stringify(
          [
            ...(this.owner("twitch").authorization.session?.scopes ?? []),
          ].sort(),
        ) === chatScopes;
      let initial: TwitchPyramidState | undefined;
      let settingsUnavailable = false;
      try {
        const read = await abortable(signal, () =>
          this.options.twitchPyramids!.read(session.accountId, isCurrent),
        );
        initial = this.rememberTwitchPyramid(read, session.accountId);
      } catch {
        settingsUnavailable = true;
        this.pyramidReadDueAt = Date.now() + 1000;
        // Optional recognition settings recover on the existing account timer.
      }
      if (!isCurrent()) return;
      const resource = makeTwitchPyramidIntake({
        accountId: session.accountId,
        initial,
        hooks: this.options.twitchPyramids,
        demand: this.options.hooks.eventDemand,
        isCurrent,
        signal,
      });
      if (settingsUnavailable) resource.unavailable();
      pyramidIntake = resource;
      const captured = { accountId: session.accountId, resource, isCurrent };
      this.pyramids = captured;
      if (settingsUnavailable) this.schedule("twitch");
      signal.addEventListener(
        "abort",
        () => {
          resource.close();
          if (this.pyramids === captured) this.pyramids = undefined;
        },
        { once: true },
      );
    }
    let notificationMetadataTask: Promise<void> | undefined;
    if (provider === "twitch" && this.options.hooks.eventDemand) {
      const isCurrent = () =>
        !signal.aborted &&
        !this.stopping &&
        this.owner("twitch").lifecycle === "open" &&
        this.owner("twitch").connectionIdentity === identity &&
        this.owner("twitch").chatBindingRevision === chatBindingRevision &&
        this.owner("twitch").authorization.session?.accountId ===
          session.accountId &&
        JSON.stringify(
          [
            ...(this.owner("twitch").authorization.session?.scopes ?? []),
          ].sort(),
        ) === chatScopes;
      const selectedKinds = new Set<TwitchIrcMetadataNotice["kind"]>();
      const updateKinds = () => {
        const selected = this.options.hooks.eventDemand!.events(
          "twitch",
          session.accountId,
        );
        const events = {
          chat: ["stream3.twitch.chat.message"],
          "watch-streak": ["channel.chat.notification.watch_streak"],
          "sub-gift": [
            "channel.chat.notification.sub_gift",
            "channel.chat.notification.shared_chat_sub_gift",
          ],
          resub: [
            "channel.chat.notification.resub",
            "channel.chat.notification.shared_chat_resub",
          ],
        } as const;
        selectedKinds.clear();
        for (const kind of Object.keys(events) as Array<keyof typeof events>)
          if (
            selected.type === "all" ||
            selected.events.has("") ||
            events[kind].some((event) => selected.events.has(event))
          )
            selectedKinds.add(kind);
        return selectedKinds.size > 0;
      };
      const resource = makeTwitchIrcMetadata(
        {
          accountId: session.accountId,
          session: () => hooks.session(),
          login: () =>
            connectionProfile.profile_status === "available"
              ? connectionProfile.broadcastUserName
              : undefined,
          demand: {
            current: updateKinds,
            subscribe: this.options.hooks.eventDemand.subscribe,
          },
          selected: (kind) => selectedKinds.has(kind),
          isCurrent,
          ...(this.options.twitchIrcMetadataEndpoint
            ? { endpoint: this.options.twitchIrcMetadataEndpoint }
            : {}),
        },
        signal,
      );
      notificationMetadata = resource;
      const captured = { accountId: session.accountId, resource, isCurrent };
      this.notificationMetadata = captured;
      notificationMetadataTask = resource.closed.finally(() => {
        if (this.notificationMetadata === captured)
          this.notificationMetadata = undefined;
      });
    }
    if (provider === "youtube") {
      this.youtubeIntake.start(
        controller,
        hooks,
        youtubeChecks,
        youtubeSupportTarget,
      );
      return;
    }
    const eventTask = Promise.resolve()
      .then(() => {
        if (signal.aborted || this.stopping) return;
        return provider === "twitch"
          ? (this.options.twitchEventStream ?? twitchEvents)(hooks, signal)
          : this.listenKick(hooks, signal);
      })
      .catch((error) => {
        if (!signal.aborted) {
          hooks.health(
            "degraded",
            error instanceof ProviderError
              ? error.message
              : "Alert delivery stopped. Retry the connection.",
          );
          // Kick receive health and all its sibling observers share this lease.
          // A terminal receive failure cannot leave an assigned, apparently live worker.
          if (provider === "kick") controller.abort();
        }
      })
      .finally(() => {
        if (provider === "twitch") stopConnection();
      });
    const emoteProviders: readonly ("bttv" | "7tv")[] =
      provider === "twitch" && this.options.hooks.emotes
        ? ["bttv", "7tv"]
        : provider === "kick" && this.options.hooks.kickEmotes
          ? ["7tv"]
          : [];
    const emoteTasks = emoteProviders.map((emoteProvider) => {
      const emoteSignal = AbortSignal.any([signal]);
      const isCurrent = () =>
        !signal.aborted &&
        !this.stopping &&
        this.owner(provider).lifecycle === "open" &&
        this.owner(provider).connectionIdentity === identity &&
        this.owner(provider).chatBindingRevision === chatBindingRevision &&
        this.owner(provider).authorization.session?.accountId ===
          session.accountId;
      const catalog = this.channelCatalogs.bind(
        provider === "kick" ? "kick" : "twitch",
        emoteProvider,
        session.accountId,
        isCurrent,
        emoteSignal,
      );
      const health = (
        status: "connecting" | "observing" | "gap",
        reason?: string,
      ) => {
        if (!isCurrent()) return;
        catalog.health(status);
        this.update(provider, {
          emoteEvents: {
            ...this.owner(provider).connection.emoteEvents,
            [emoteProvider]: {
              status,
              ...(reason ? { reason: reason.slice(0, 2000) } : {}),
            },
          },
        });
      };
      const stream: ChannelEmoteStream =
        provider === "kick"
          ? (this.options.kickEmoteStream ??
            ((hooks, signal) => this.sevenTV.observe("kick", hooks, signal)))
          : (this.options.twitchEmoteStreams?.[emoteProvider] ??
            (emoteProvider === "bttv"
              ? runTwitchBttvEmotes
              : (hooks, signal) =>
                  this.sevenTV.observe("twitch", hooks, signal)));
      return Promise.resolve()
        .then(() =>
          stream(
            {
              accountId: session.accountId,
              health,
              snapshot: catalog.snapshot,
              accept: async (changes, observation) => {
                const current = () => isCurrent() && observation.isCurrent();
                if (!current()) throw Error("Emote observer was superseded.");
                if (provider === "kick") {
                  await this.options.hooks.kickEmotes!({
                    accountId: session.accountId,
                    changes,
                    observation,
                    isCurrent,
                    signal: emoteSignal,
                    retrying: (waiting) => {
                      if (current())
                        health(
                          waiting ? "gap" : "observing",
                          waiting
                            ? "Waiting for Kick emote storage admission; the captured batch will retry."
                            : undefined,
                        );
                    },
                  });
                  return;
                }
                if (
                  !changes.length ||
                  changes.length > 100 ||
                  !Number.isSafeInteger(observation.sequence) ||
                  observation.sequence < 0 ||
                  !observation.epoch ||
                  observation.epoch.length > 100 ||
                  !Number.isSafeInteger(observation.observedAt) ||
                  observation.observedAt < 0
                )
                  throw Error("Invalid emote observation identity.");
                const batch = changes.map(
                  (change, index): TwitchOperationalObservation => {
                    if (
                      change.action !== "added" &&
                      change.action !== "removed"
                    )
                      throw Error("Invalid emote transition.");
                    const fields = Schema.decodeUnknownSync(
                      TwitchEmoteFieldsSchema,
                    )({
                      ...connectionProfile,
                      account_id: session.accountId,
                      broadcaster_user_id: session.accountId,
                      observed_at: new Date(
                        observation.observedAt,
                      ).toISOString(),
                      emote_provider: emoteProvider,
                      emote_id: change.id,
                      emote: change.name,
                      imageUrl: change.imageUrl,
                    });
                    return {
                      accountId: session.accountId,
                      observedAt: observation.observedAt,
                      input: {
                        id: `emote:${createHash("sha256")
                          .update(
                            JSON.stringify([
                              emoteProvider,
                              session.accountId,
                              observation.epoch,
                              observation.sequence,
                              index,
                            ]),
                          )
                          .digest("hex")}`,
                        source: "twitch",
                        type: "event",
                        event: `stream3.twitch.${emoteProvider}.emote.${change.action}`,
                        userId: "",
                        fields: {
                          account_id: fields.account_id,
                          broadcaster_user_id: fields.broadcaster_user_id,
                          observed_at: fields.observed_at,
                          emote_provider: fields.emote_provider,
                          emote_id: fields.emote_id,
                          emote: fields.emote,
                          imageUrl: fields.imageUrl,
                          profile_status: fields.profile_status,
                          broadcastUserId: fields.broadcastUserId,
                          ...(fields.profile_status === "available"
                            ? {
                                broadcastUser: fields.broadcastUser,
                                broadcastUserName: fields.broadcastUserName,
                                broadcastIsAffiliate:
                                  fields.broadcastIsAffiliate,
                                broadcastIsPartner: fields.broadcastIsPartner,
                              }
                            : {}),
                        },
                      },
                    };
                  },
                );
                await this.options.hooks.emotes!(batch, current);
              },
            },
            emoteSignal,
          ),
        )
        .catch((error) => {
          if (isCurrent())
            health(
              "gap",
              error instanceof Error
                ? error.message
                : "Emote observations stopped.",
            );
        })
        .finally(catalog.release);
    });
    const task = Promise.all([
      eventTask,
      ...emoteTasks,
      ...(notificationMetadataTask ? [notificationMetadataTask] : []),
    ])
      .then(() => undefined)
      .finally(() => {
        if (this.owner(provider).worker?.controller === controller)
          this.owner(provider).worker = undefined;
      });
    this.owner(provider).worker = {
      controller,
      task,
      stop: provider === "twitch" ? stopConnection : undefined,
    };
    if (provider === "twitch")
      await this.exclusive("twitch-bot", () => this.activateBot());
  }
  private async listenKick(hooks: EventHooks, signal: AbortSignal) {
    let failures = 0;
    while (!signal.aborted) {
      try {
        const session = await hooks.session();
        const existing = decodeProvider(
          Schema.Struct({
            data: Schema.Array(
              Schema.Struct({
                event: Schema.String,
                broadcaster_user_id: Schema.Union([
                  Schema.String,
                  Schema.Number,
                ]),
              }),
            ),
          }),
          await hooks.request(
            `https://api.kick.com/public/v1/events/subscriptions?broadcaster_user_id=${session.accountId}`,
          ),
        );
        const missing = kickEvents.filter(
          (name) =>
            !existing.data?.some(
              (item) =>
                item.event === name &&
                String(item.broadcaster_user_id) === session.accountId,
            ),
        );
        if (missing.length) {
          const created = decodeProvider(
            Schema.Struct({
              data: Schema.Array(
                Schema.Struct({
                  name: Schema.String,
                  subscription_id: Schema.optional(
                    Schema.Union([Schema.String, Schema.Number]),
                  ),
                  error: Schema.optional(Schema.NullOr(Schema.String)),
                }),
              ),
            }),
            await hooks.request(
              "https://api.kick.com/public/v1/events/subscriptions",
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  broadcaster_user_id: Number(session.accountId),
                  method: "webhook",
                  events: missing.map((name) => ({ name, version: 1 })),
                }),
              },
            ),
          );
          if (
            !Array.isArray(created.data) ||
            missing.some(
              (name) =>
                !created.data.some(
                  (item) =>
                    item.name === name && item.subscription_id && !item.error,
                ),
            )
          )
            throw new Error(
              "Some Kick alert subscriptions could not be created",
            );
        }
        this.options.hooks.relayAccount(session.accountId);
        hooks.health("listening");
        failures = 0;
        const wake = new AbortController();
        this.kickReconcile = wake;
        try {
          await sleep(1800000, undefined, {
            signal: AbortSignal.any([signal, wake.signal]),
          });
        } catch (error) {
          if (!wake.signal.aborted || signal.aborted) throw error;
        } finally {
          if (this.kickReconcile === wake) this.kickReconcile = undefined;
        }
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof ProviderError && error.status === 401) throw error;
        hooks.health(
          "degraded",
          "Kick alert setup could not complete. Retrying…",
        );
        await sleep(
          Math.max(
            error instanceof ProviderError ? error.retryAfterMs : 0,
            Math.min(300000, 30000 * 2 ** failures++),
          ),
          undefined,
          { signal },
        );
      }
    }
  }
  upcomingAdIdentity() {
    const owner = this.owner("twitch");
    return {
      accountId: owner.connection.accountId,
      generation: owner.generation,
      connected: !this.stopping && owner.connection.status === "connected",
      authorized: owner.connection.scopes.includes("channel:read:ads"),
    };
  }
  private upcomingRead?: Promise<{
    streamId: string;
    nextAdAt: string | null;
    duration: number;
    snoozes: number;
    observedAt: number;
  } | null>;
  async upcomingAdObservation(freshAfter: number, signal: AbortSignal) {
    if (this.upcomingRead)
      throw new TwitchAdError(
        "failure",
        "The previous upcoming-ad observation is still closing.",
      );
    const identity = this.upcomingAdIdentity();
    if (!identity.connected || !identity.authorized || !identity.accountId)
      throw new TwitchAdError(
        "failure",
        "Connect Twitch with ad-read access to monitor upcoming ads.",
      );
    const observedAt = Date.now();
    const work = Promise.allSettled([
      (async () => {
        const sampledAt = (schedule: AutomationPlatformResult) => {
          const value = schedule.sampled_at;
          if (typeof value !== "string" || !Number.isFinite(Date.parse(value)))
            throw new TwitchAdError(
              "failure",
              "Twitch returned an invalid ad schedule observation time.",
            );
          return Date.parse(value);
        };
        const schedule = await this.readAdSchedule(signal, {
          type: "after",
          time: freshAfter,
        });
        if (sampledAt(schedule) < freshAfter)
          throw new TwitchAdError(
            "failure",
            "Ad schedule observation is too old for this warning.",
          );
        return schedule;
      })(),
      this.withLiveAccount(
        "twitch",
        async (account, request) =>
          decodeTwitchLiveStream(
            await request(
              `https://api.twitch.tv/helix/streams?${new URLSearchParams({ user_id: account.accountId! })}`,
            ),
            account.accountId!,
          ),
        {
          signal,
          retainRefresh: true,
          freshness: { type: "after", time: freshAfter },
        },
      ),
    ] as const).then(([scheduleResult, streamResult]) => {
      if (scheduleResult.status === "rejected") throw scheduleResult.reason;
      if (streamResult.status === "rejected") throw streamResult.reason;
      const schedule = scheduleResult.value,
        stream = streamResult.value;
      const current = this.upcomingAdIdentity();
      if (
        signal.aborted ||
        identity.generation !== current.generation ||
        identity.accountId !== current.accountId
      )
        throw new TwitchAdError(
          "failure",
          "Twitch account changed during upcoming-ad observation.",
        );
      return stream
        ? {
            streamId: stream.streamId,
            nextAdAt: schedule.next_ad_at as string | null,
            duration: schedule.duration_seconds as number,
            snoozes: schedule.snooze_count as number,
            observedAt,
          }
        : null;
    });
    this.upcomingRead = work;
    try {
      return await work;
    } finally {
      if (this.upcomingRead === work) this.upcomingRead = undefined;
    }
  }
  private adOperations = 0;
  private readAdSchedule(
    signal?: AbortSignal,
    freshness: ReadFreshness = { type: "in-flight" },
  ) {
    return this.withLiveAccount(
      "twitch",
      (account, request) =>
        executeTwitchAd(
          account,
          { provider: "twitch", type: "ad-schedule" },
          request,
        ),
      {
        signal,
        retainRefresh: true,
        requiredScopes: ["channel:read:ads"],
        freshness,
      },
    );
  }
  private async authenticated(
    provider: AccountCredentialKey,
    url: string,
    init: RequestInit,
    ownerSignal: AbortSignal,
    observer?: {
      authorize?: () => Promise<void>;
      dispatch: () => void;
      response: (status: number) => void;
    },
    retainRefresh = false,
    retryUnauthorized = true,
    freshness: ReadFreshness = { type: "in-flight" },
  ) {
    const signal = init.signal
      ? AbortSignal.any([ownerSignal, init.signal])
      : ownerSignal;
    signal.throwIfAborted();
    let session = await (retainRefresh
      ? this.refresh(provider)
      : abortable(signal, () => this.refresh(provider)));
    const send = async () => {
      if (observer?.authorize) await observer.authorize();
      if (signal.aborted) throw signal.reason;
      const headers = new Headers(init.headers);
      headers.set("Authorization", `Bearer ${session.accessToken}`);
      if (credentialProvider(provider) === "twitch")
        headers.set("Client-Id", session.clientId);
      observer?.dispatch();
      if (shareableProviderRead(url, init))
        return this.reads.read({ url, headers, signal, freshness }).then(
          (result) => {
            observer?.response(result.status);
            return result.body;
          },
          (error) => {
            if (error instanceof ProviderError)
              observer?.response(error.status);
            throw error;
          },
        );
      this.reads.invalidate(providerDataOrigins[credentialProvider(provider)]);
      return this.api
        .request(url, { ...init, headers }, signal, observer?.response)
        .finally(() => this.reads.invalidate(new URL(url).origin));
    };
    try {
      return await send();
    } catch (error) {
      if (
        signal.aborted ||
        !retryUnauthorized ||
        !(error instanceof ProviderError) ||
        error.status !== 401
      )
        throw error;
      session = await (retainRefresh
        ? this.refresh(provider, true)
        : abortable(signal, () => this.refresh(provider, true)));
      return send();
    }
  }
  async setYoutubeBroadcast(target: YoutubeBroadcastTarget | null) {
    if (
      target &&
      target.accountId !== this.owner("youtube").connection.accountId
    )
      return;
    const changed =
      this.youtubeTarget?.accountId !== target?.accountId ||
      this.youtubeTarget?.broadcastId !== target?.broadcastId;
    if (!changed && !this.youtubeTargetChanged) return;
    if (changed) {
      this.youtubeTarget = target;
      this.youtubeTargetChanged = true;
      // Cancel old delivery and commands before waiting for the new event.
      void this.youtubeIntake.stop();
      this.owner("youtube").videoId = undefined;
      this.owner("youtube").chatId = undefined;
      for (const operation of this.owner("youtube").operations)
        operation.abort(
          new Error("YouTube broadcast changed. Refresh and try again."),
        );
      this.live.reset("youtube");
      this.options.hooks.resetChat?.("youtube");
    }
    const expected = this.youtubeTarget;
    await this.youtubeRefresh?.catch(() => {});
    if (this.owner("youtube").connection.status === "connected") {
      try {
        await this.refreshYoutube(true);
        if (this.youtubeTarget === expected) this.youtubeTargetChanged = false;
      } catch {
        // Intake failure must not invalidate the broadcast worker's media status.
        // Keep the binding dirty so the next projection retries this same event.
        if (!this.stopping && this.youtubeTarget === expected)
          this.update("youtube", {
            events: "degraded",
            eventError: "Could not attach to this broadcast's chat. Retrying…",
          });
      }
    }
  }
  refreshYoutube(force = false, signal?: AbortSignal): Promise<void> {
    // A single owner activates the shared event stream. Cancellation detaches only this caller.
    if (signal) return abortable(signal, () => this.refreshYoutube(force));
    if (!force && this.youtubeIntake.listening) return Promise.resolve();
    if (this.youtubeRefresh) return this.youtubeRefresh;
    const work = this.withLiveAccount(
      "youtube",
      async (_account, _request, check) => {
        // The old worker can still be refreshing its credentials. Join it outside
        // the lock, then serialize configuration and activation with grant rotation.
        await this.stopWorker("youtube");
        await this.exclusive("youtube", async () => {
          check();
          await this.activate("youtube", force ? 3 : 1);
        });
      },
    );
    this.youtubeRefresh = work.finally(() => {
      this.youtubeRefresh = undefined;
    });
    return this.youtubeRefresh;
  }
  youtubeBroadcastMonitoringStatus() {
    return this.youtubeBroadcastMonitor.status();
  }
  changeYoutubeBroadcastMonitoring(
    accountId: string,
    change: YoutubeBroadcastMonitoringChange,
    signal?: AbortSignal,
  ) {
    return this.youtubeBroadcastMonitor.change(accountId, change, signal);
  }
  refreshYoutubeBroadcastMonitoring(accountId: string, signal?: AbortSignal) {
    return this.youtubeBroadcastMonitor.refresh(accountId, signal);
  }
  pollYoutubeBroadcasts(signal?: AbortSignal, forceDiscovery = false) {
    return this.youtubeBroadcastMonitor.poll(signal, forceDiscovery);
  }
  private abortLive(provider: AccountCredentialKey) {
    this.reads.invalidate(providerDataOrigins[credentialProvider(provider)]);
    if (provider === "youtube") {
      void this.youtubeIntake.stop();
      this.youtubeSubscriberObserver.retire();
      this.youtubeBroadcastMonitor.abort();
      this.youtubeTarget = null;
      this.youtubeTargetChanged = false;
    }
    this.owner(provider).videoId = undefined;
    this.owner(provider).chatId = undefined;
    for (const controller of this.owner(provider).operations ?? [])
      controller.abort(new Error("Account changed. Refresh and try again."));
    for (const controller of this.owner(provider).accountReads)
      controller.abort(new Error("Account changed. Refresh and try again."));
    if (credentialRole(provider) !== "bot")
      this.live.reset(credentialProvider(provider));
  }
  kickChatInternal(value: Parameters<KickControls["chatInternal"]>[0]) {
    return this.kickControls.chatInternal(value);
  }
  async deleteAuthenticatedMessage(
    target: ChatMessage,
    accountId: string,
    current: () => boolean,
    signal: AbortSignal,
    botId?: string,
  ) {
    const provider = target.platform;
    if (
      !target.providerMessageId?.trim() ||
      target.id !==
        provider + ":" + target.channelId + ":" + target.providerMessageId
    )
      return "unavailable" as const;
    const credential: AccountCredentialKey =
      botId === undefined ? provider : `${provider}-bot`;
    const primary = this.owner(provider),
      generation = primary.generation;
    const allowed = () => {
      const actor = this.owner(credential);
      return (
        primary.generation === generation &&
        primary.lifecycle === "open" &&
        primary.connection.status === "connected" &&
        primary.authorization.session?.accountId === accountId &&
        primary.connection.accountId === accountId &&
        actor.lifecycle === "open" &&
        actor.authorization.session?.accountId === (botId ?? accountId) &&
        actor.connection.accountId === (botId ?? accountId) &&
        actor.connection.status === "connected" &&
        liveCapabilities({
          provider,
          status: actor.connection.status,
          scopes: actor.authorization.session.scopes,
        }).delete &&
        (provider !== "youtube" || primary.chatId === target.channelId)
      );
    };
    if (!allowed()) return "insufficient-role" as const;
    let dispatched = false,
      status: number | undefined;
    try {
      await this.withLiveAccount(
        credential,
        (account, request) =>
          this.live.execute(
            { ...account, accountId },
            { provider, action: "delete", target: target.id },
            request,
            target,
            undefined,
            undefined,
            botId,
          ),
        {
          signal,
          capturedCurrent: () => allowed() && current(),
          observer: {
            dispatch: () => {
              dispatched = true;
            },
            response: (value) => {
              status = value;
            },
            retryUnauthorized: false,
          },
        },
      );
    } catch {
      if (!dispatched)
        return allowed()
          ? ("unavailable" as const)
          : ("insufficient-role" as const);
    }
    if (status === 204) return "deleted" as const;
    if (status === 401 || status === 403) return "insufficient-role" as const;
    // A 404 can also denote a missing broadcaster or author. Only the
    // authenticated feed can establish an earlier deletion.
    if (status && status >= 400 && status < 500) return "rejected" as const;
    return "uncertain" as const;
  }
  liveControl(
    provider: AccountProvider,
    input: LiveCommand,
    target?: ChatMessage,
    signal?: AbortSignal,
  ): ReturnType<LiveAccounts["execute"]> {
    if (
      provider === "kick" &&
      input.provider === "kick" &&
      (input.action === "title" || input.action === "category")
    )
      return this.kickControls
        .channel(
          input.action === "title"
            ? { type: "title", provider: "kick", text: input.text }
            : {
                type: "category",
                provider: "kick",
                categoryId: input.categoryId,
              },
          signal,
        )
        .then(() => ({ ok: true as const }));
    if (
      provider === "kick" &&
      input.provider === "kick" &&
      (input.action === "ban" ||
        input.action === "timeout" ||
        input.action === "unban")
    ) {
      try {
        const identity = this.owner("kick").connectionIdentity;
        const selected = this.live.prepareModeration(
          this.owner("kick").connection,
          input,
          target,
        );
        return this.kickControls
          .ban(
            {
              type: "moderate",
              provider: "kick",
              action: input.action,
              userId: selected.userId,
              ...(input.action === "timeout"
                ? { duration: input.duration }
                : {}),
            },
            signal,
          )
          .then(() =>
            selected.acknowledge(
              this.owner("kick").connectionIdentity === identity &&
                this.owner("kick").connection.status === "connected",
            ),
          );
      } catch (error) {
        return Promise.reject(error);
      }
    }
    if (
      provider === "twitch" &&
      input.provider === "twitch" &&
      input.action === "send"
    )
      return this.twitchChatSendControl(
        {
          type: "chat",
          provider: "twitch",
          text: input.text,
          ...(input.replyToMessageId !== undefined
            ? { replyToMessageId: input.replyToMessageId }
            : {}),
        },
        { kind: "reserved-direct" },
        signal,
      ).then((result) => ({
        ok: true as const,
        messageId: Schema.decodeUnknownSync(TwitchChatSendResultSchema)(result)
          .message_id,
      }));
    if (
      provider === "twitch" &&
      input.provider === "twitch" &&
      input.action === "clear"
    )
      return this.clearChatControl(
        { kind: "reserved-direct", accountId: input.accountId },
        signal,
      ).then(() => ({ ok: true as const }));
    if (
      provider === "twitch" &&
      input.provider === "twitch" &&
      input.action === "category"
    )
      return this.categoryControl(
        { provider: "twitch", type: "category", categoryId: input.categoryId },
        { kind: "reserved-direct" },
        signal,
      ).then(() => ({ ok: true as const }));
    if (
      provider === "twitch" &&
      input.provider === "twitch" &&
      input.action === "title"
    )
      return this.titleControl(
        { provider: "twitch", type: "title", text: input.text },
        { kind: "reserved-direct" },
        signal,
      ).then(() => ({ ok: true as const }));
    if (
      provider === "twitch" &&
      input.provider === "twitch" &&
      input.action === "mode"
    )
      return this.reservedControl(
        {
          provider: "twitch",
          type: "chat-mode",
          mode: input.mode,
          enabled: input.enabled,
        },
        signal,
      ).then(() => ({ ok: true as const }));
    if (
      provider === "twitch" &&
      input.provider === "twitch" &&
      (input.action === "ban" ||
        input.action === "timeout" ||
        input.action === "unban")
    ) {
      const expected = input.action === "unban" ? 204 : 200;
      return this.withAccountOperation({
        provider: "twitch",
        effect: "write",
        execute: (account, request, check, dispatch) =>
          this.live.execute(
            account,
            input,
            async (url, init) => {
              const value = await request(url, init);
              const state = dispatch();
              if (state.phase !== "response" || state.status !== expected)
                throw new TwitchBanError(
                  "unknown",
                  "Twitch did not confirm moderation. Check the current ban or timeout before trying again.",
                );
              check();
              return value;
            },
            target,
            check,
            (userId) =>
              this.supersedeRestoration(account.accountId!, userId, check),
          ),
        failure: (state, error) => {
          if (state.phase === "response" && state.status === expected)
            return {
              ok: true as const,
              acknowledged: true,
              details_available: false,
            };
          if (
            state.phase === "response" &&
            [400, 401, 403, 409, 429].includes(state.status)
          )
            throw new TwitchBanError(
              "failure",
              "Twitch rejected this moderation request. Check the current ban or timeout and connection.",
            );
          if (state.phase !== "idle")
            throw new TwitchBanError(
              "unknown",
              "Twitch did not confirm moderation. Check the current ban or timeout before trying again.",
            );
          if (error instanceof TwitchBanError) throw error;
          throw new TwitchBanError(
            "failure",
            "Moderation could not be prepared. Refresh chat and check the Twitch connection.",
          );
        },
        matches: (url, init) =>
          new URL(url).origin === "https://api.twitch.tv" &&
          new URL(url).pathname === "/helix/moderation/bans" &&
          init.method === (input.action === "unban" ? "DELETE" : "POST"),
        signal,
        project: (state, result) => {
          if (state.phase === "response" && state.status === expected)
            return result;
          throw new TwitchBanError(
            "unknown",
            "Twitch did not confirm moderation. Check the current ban or timeout before trying again.",
          );
        },
      });
    }
    if (
      provider === "kick" &&
      input.provider === "kick" &&
      input.action === "send"
    )
      return this.kickControls
        .chat({ ...input, provider: "kick" }, signal, true)
        .then((result) => ({
          ok: true as const,
          ...(typeof result.message_id === "string"
            ? { messageId: result.message_id }
            : {}),
        }));
    if (
      provider === "youtube" &&
      [
        "settings",
        "title",
        "category",
        "description",
        "title-description",
      ].includes(input.action)
    )
      return this.youtubeControls.metadata(
        (signal, outcome) =>
          this.withLiveAccount(
            provider,
            (account, request) =>
              this.live.execute(account, input, request, target),
            { signal, metadataOutcome: outcome },
          ),
        (video_id) => ({
          ok: true as const,
          acknowledged: true,
          details_available: false,
          video_id,
        }),
        signal,
      );
    if (
      provider === "youtube" &&
      input.provider === "youtube" &&
      input.action === "send"
    )
      return this.youtubeControls
        .chatWrite({ ...input, type: "send" }, signal)
        .then((value) => {
          const result = Schema.decodeUnknownSync(YoutubeChatSendResultSchema)(
            value,
          );
          return {
            ok: true as const,
            acknowledged: true,
            details_available: result.details_available,
            ...(result.message_id ? { messageId: result.message_id } : {}),
          };
        });
    return this.withLiveAccount(
      provider,
      (account, request) => this.live.execute(account, input, request, target),
      { signal },
    );
  }
  private wakeRestorations = () => {
    Queue.offerUnsafe(this.restorationWake, undefined);
  };
  private restorationChanged = () => {
    this.wakeRestorations();
    this.options.hooks.changed();
  };
  private currentCheck(check: () => void) {
    return () => {
      try {
        check();
        return true;
      } catch {
        return false;
      }
    };
  }
  private restorationAccount() {
    const owner = this.owner("twitch"),
      account = owner.connection;
    return !this.stopping &&
      owner.lifecycle === "open" &&
      owner.authorization.type === "authenticated" &&
      account.status === "connected" &&
      account.accountId === owner.authorization.session.accountId
      ? account
      : null;
  }
  private restorationAuthorized(account: AccountConnection | null) {
    return (
      !!account &&
      account.scopes.includes("channel:manage:moderators") &&
      account.scopes.includes("moderator:manage:banned_users")
    );
  }
  async moderatorRestorations(): Promise<TwitchModeratorRestorationHistory> {
    const account = this.restorationAccount();
    return this.options.moderatorRestorations
      ? this.options.moderatorRestorations.history(
          account?.accountId ?? null,
          this.restorationAuthorized(account),
        )
      : {
          jobs: [],
          activeLimit: 256,
          terminalLimit: 200,
          accountId: account?.accountId ?? null,
          authorized: false,
        };
  }
  private async supersedeRestoration(
    accountId: string,
    targetId: string,
    check: () => void,
  ) {
    const hooks = this.options.moderatorRestorations;
    if (!hooks) return;
    await hooks.supersede(
      accountId,
      targetId,
      randomUUID(),
      this.currentCheck(check),
    );
    this.restorationChanged();
  }
  async recoverModeratorRestoration(
    recovery: TwitchModeratorRestorationRecovery,
    signal?: AbortSignal,
  ): Promise<{ job: TwitchModeratorRestorationJob }> {
    const hooks = this.options.moderatorRestorations;
    if (!hooks)
      throw new RequestError("Moderator restoration history is unavailable.");
    if (recovery.action === "abandon")
      return this.holdModeration(
        async () => {
          if (signal?.aborted) throw new RequestError("Recovery canceled.");
          const job = await hooks.get(recovery.jobId);
          if (job.revision !== recovery.expectedRevision)
            throw new RequestError(
              "Moderator restoration changed. Refresh history.",
              409,
            );
          const next = await hooks.transition(
            { id: job.id, revision: job.revision, change: { type: "abandon" } },
            () => !this.stopping && !signal?.aborted,
          );
          this.restorationChanged();
          return { job: next };
        },
        (message) => new TwitchBanError("failure", message),
      );
    return {
      job: await this.attemptRestoration(
        recovery.jobId,
        recovery.expectedRevision,
        recovery.action,
        signal,
      ),
    };
  }
  private async attemptRestoration(
    id: string,
    revision: number,
    mode: "automatic" | "reconcile" | "restore",
    signal?: AbortSignal,
  ): Promise<TwitchModeratorRestorationJob> {
    const hooks = this.options.moderatorRestorations!;
    return this.withAccountOperation({
      provider: "twitch",
      effect: "write",
      execute: async (account, request, check, dispatch) => {
        if (!this.restorationAuthorized(account))
          throw new TwitchBanError(
            "failure",
            "Reconnect Twitch with moderator and banned-user management permissions.",
          );
        let job = await hooks.get(id);
        check();
        if (job.revision !== revision || job.accountId !== account.accountId)
          throw new TwitchBanError(
            "failure",
            "Moderator restoration changed or belongs to another account. Refresh history.",
          );
        if (
          mode === "reconcile" &&
          [
            "prepared",
            "demoted",
            "demoting",
            "timing-out",
            "restoring",
          ].includes(job.phase)
        ) {
          job = await hooks.transition(
            {
              id: job.id,
              revision: job.revision,
              change: {
                type: "hold",
                reason: "persistence-unconfirmed",
                stage:
                  job.phase === "demoting"
                    ? "demotion"
                    : job.phase === "timing-out"
                      ? "timeout"
                      : job.phase === "restoring"
                        ? "restoration"
                        : null,
                attemptId: job.lastAttemptId ?? undefined,
              },
            },
            this.currentCheck(check),
          );
          this.restorationChanged();
        }
        if (!["waiting", "needs-attention"].includes(job.phase))
          throw new TwitchBanError(
            "failure",
            "This restoration cannot be recovered in its current state.",
          );
        return restoreModerator(job, mode, request, check, {
          hooks,
          isCurrent: this.currentCheck(check),
          dispatch,
          changed: this.restorationChanged,
        });
      },
      failure: (state, error) => {
        if (error instanceof RequestError) throw error;
        throw new TwitchBanError(
          state.phase === "idle" ? "failure" : "unknown",
          "Moderator restoration could not finish. Refresh history before trying again.",
        );
      },
      matches: (url, init) =>
        new URL(url).origin === "https://api.twitch.tv" &&
        new URL(url).pathname === "/helix/moderation/moderators" &&
        init.method === "POST",
      signal,
    });
  }
  private async restorationTick(signal: AbortSignal): Promise<number | null> {
    const hooks = this.options.moderatorRestorations,
      account = this.restorationAccount();
    if (!hooks || !this.restorationAuthorized(account) || !account?.accountId)
      return null;
    if (this.moderationPending) return 1000;
    const due = await hooks.snapshotDue(account.accountId, Date.now());
    if (due.job) {
      await this.attemptRestoration(
        due.job.id,
        due.job.revision,
        "automatic",
        signal,
      );
      return 0;
    }
    return due.nextDue === null ? null : Math.max(0, due.nextDue - Date.now());
  }
  private moderationPending = false;
  private moderationWork?: Promise<unknown>;
  private holdModeration<T>(
    execute: () => Promise<T>,
    failureError: (message: string) => RequestError,
  ): Promise<T> {
    if (this.stopping) throw failureError("Account mutation is closing.");
    if (this.moderationPending)
      throw failureError(
        "An account mutation is still pending. Wait before trying again.",
      );
    this.moderationPending = true;
    const work = Promise.resolve().then(execute);
    this.moderationWork = work;
    const settled = () => {
      if (this.moderationWork === work) {
        this.moderationPending = false;
        this.moderationWork = undefined;
        this.wakeRestorations();
      }
    };
    void work.then(settled, settled);
    return work;
  }
  private async withAccountOperation<T>(
    options: AccountOperationOptions<T>,
    deadlineMs = 20_000,
  ): Promise<T> {
    const {
      provider,
      effect,
      execute,
      failure,
      signal,
      expectedReadStatus,
      requiredScopes,
      capturedCurrent,
    } = options;
    const write = options.effect === "write" ? options : undefined;
    const controller = new AbortController();
    let state: TwitchModerationDispatch = { phase: "idle" };
    let stop!: () => void;
    const interrupted = new Promise<T>((resolve, reject) => {
      stop = () => {
        controller.abort(new Error("Account operation canceled or timed out."));
        try {
          resolve(failure(state, controller.signal.reason));
        } catch (error) {
          reject(error);
        }
      };
    });
    signal?.addEventListener("abort", stop, { once: true });
    if (signal?.aborted) stop();
    const timer = setTimeout(stop, deadlineMs);
    const observer: AccountRequestObserver = {
      matches: write?.matches ?? (() => false),
      retryUnauthorized: false,
      body: (value) => write?.body?.(state, value),
      dispatch: () => {
        state = { phase: "dispatched" };
        write?.observeDispatch?.(state);
      },
      response: (status) => {
        state = { phase: "response", status };
        write?.observeDispatch?.(state);
      },
    };
    let work: Promise<T>;
    try {
      const run = () =>
        this.withLiveAccount(
          provider,
          (account, request, check) =>
            execute(
              account,
              request,
              check,
              () => state,
              () => {
                state = { phase: "idle" };
              },
              { signal: controller.signal, observer },
            ),
          {
            signal: controller.signal,
            observer,
            retainRefresh: true,
            expectedReadStatus,
            requiredScopes,
            capturedCurrent,
          },
        );
      work =
        effect === "read"
          ? Promise.resolve().then(run)
          : this.holdModeration(run, (message) => new RequestError(message));
    } catch (error) {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
      if (error instanceof RequestError)
        return rejectBeforeDispatch(failure, error.message);
      throw error;
    }
    try {
      const result = await Promise.race([work, interrupted]);
      return write?.project ? write.project(state, result) : result;
    } catch (error) {
      return failure(state, error);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
    }
  }
  async rewardCooldown(
    rewardId: string,
    signal?: AbortSignal,
  ): Promise<TwitchRewardCooldownRead> {
    return this.withAccountOperation({
      provider: "twitch",
      effect: "read",
      execute: (account, request, check) =>
        readTwitchRewardCooldown(account, rewardId, request, check),
      failure: (_state, error) => rewardCooldownReadFailure(error),
      signal,
      expectedReadStatus: 200,
      requiredScopes: [
        "channel:read:redemptions",
        "channel:manage:redemptions",
      ],
    });
  }
  private rewardUpdateControl(
    operation: TwitchRewardUpdateOperation,
    admission: TwitchRewardUpdateAdmission,
    signal?: AbortSignal,
  ): Promise<AutomationPlatformResult> {
    let plan: TwitchRewardUpdatePlan | undefined;
    let details: AutomationPlatformResult | undefined;
    let localComplete = false;
    const legacy = operation.type === "reward-update";
    const failure = (state: TwitchModerationDispatch, error: unknown) => {
      if (
        plan?.mode === "reset" &&
        plan.settings.local &&
        !localComplete &&
        state.phase === "response" &&
        state.status === 200 &&
        !(error instanceof OperationError)
      )
        throw new TwitchRewardUpdateError(
          "unknown",
          "Twitch accepted the provider reset, but the local reset outcome is not yet confirmed. Inspect local settings before explicitly trying again.",
        );
      return rewardUpdateFailure(state, legacy, details, error);
    };
    return this.withAccountOperation({
      provider: "twitch",
      effect: platformActionCatalog[operation.type].policy.effect,
      execute: async (account, request, check, dispatch) => {
        const clientId = this.owner("twitch").authorization.session!.clientId;
        const current = () => {
          check();
          if (this.owner("twitch").authorization.session?.clientId !== clientId)
            throw new Error("Twitch application changed.");
        };
        const result = await executeTwitchRewardUpdate(
          account,
          operation,
          request,
          current,
          clientId,
          this.options.rewardBaselines,
          (value) => {
            plan = value;
          },
          admission.kind === "automation"
            ? {
                ...admission,
                acknowledged: () => {
                  const state = dispatch();
                  return state.phase === "response" && state.status === 200;
                },
              }
            : admission,
        );
        localComplete = true;
        return result;
      },
      failure,
      matches: (url, init) =>
        new URL(url).pathname === "/helix/channel_points/custom_rewards" &&
        init.method === "PATCH",
      signal,
      project: (state, result) => {
        if (plan?.mode === "reset" && plan.settings.local) return result;
        return rewardUpdateFailure(state, legacy, details, undefined);
      },
      body: (state, value) => {
        if (plan && state.phase === "response" && state.status === 200)
          details = rewardUpdateDetails(value, plan);
      },
      expectedReadStatus: 200,
    });
  }
  /** Called only inside the audience API's durable command reservation. */
  reservedRewardCreate(
    operation: PlatformOperation<"twitch", "reward-create">,
    signal?: AbortSignal,
  ) {
    return this.rewardManagementControl(operation, signal, {
      kind: "reserved-direct",
    });
  }
  private rewardManagementControl(
    operation: TwitchRewardManagementOperation,
    signal?: AbortSignal,
    admission?:
      | ((plan: PlatformPreparationPlan) => Promise<void>)
      | { kind: "reserved-direct" },
  ): Promise<AutomationPlatformResult> {
    const execution = rewardManagementExecution();
    return this.withAccountOperation({
      provider: "twitch",
      effect: "write",
      execute: (account, request, check) =>
        executeTwitchRewardManagement(
          account,
          operation,
          request,
          check,
          admission,
          execution,
        ),
      failure: (_state, error) => rewardManagementFailure(execution, error),
      matches: (url, init) =>
        new URL(url).pathname === "/helix/channel_points/custom_rewards" &&
        ["POST", "PATCH", "DELETE"].includes(init.method ?? "GET"),
      signal,
      project: () => rewardManagementFailure(execution),
      expectedReadStatus: 200,
      observeDispatch: (state) =>
        observeRewardManagementDispatch(execution, state),
      requiredScopes: ["channel:manage:redemptions"],
    });
  }
  /** Called only inside the audience API's durable command reservation. */
  reservedRewardUpdate(
    operation: Extract<TwitchRewardUpdateOperation, { type: "reward-update" }>,
    signal?: AbortSignal,
  ): Promise<AutomationPlatformResult> {
    return this.rewardUpdateControl(
      operation,
      { kind: "reserved-direct" },
      signal,
    );
  }
  automationChat(
    step: TwitchChatStep | YoutubeChatStep | KickChat,
    signal?: AbortSignal,
    prepare?: (
      plan: TwitchChatSendPlan | KickChatSendPlan | YoutubeChatSendPlan,
    ) => Promise<void>,
  ): Promise<AutomationPlatformResult> {
    if (step.provider === "kick")
      return this.kickControls.chat(step, signal, false, prepare);
    if (step.provider === "youtube") {
      const invalid = youtubeChatStepError(step, true);
      if (invalid)
        return Promise.reject(new YoutubeChatWriteError("failure", invalid));
      return this.youtubeControls.chatWrite(
        { ...step, type: "send" },
        signal,
        prepare,
      );
    }
    return this.twitchChatSendControl(
      step,
      { kind: "automation", prepare },
      signal,
    );
  }
  private twitchChatSendControl(
    step: TwitchChatStep,
    admission: TwitchChatAdmission,
    signal?: AbortSignal,
  ): Promise<AutomationPlatformResult> {
    return this.twitchChatSenderControl(
      { kind: "send", step, admission },
      signal,
    );
  }
  private twitchChatSenderControl(
    input:
      | { kind: "send"; step: TwitchChatStep; admission: TwitchChatAdmission }
      | {
          kind: "announcement";
          operation: Extract<
            TwitchChatOperation,
            { type: "chat-announcement" }
          >;
          prepare?: (
            plan: TwitchChatAnnouncementPlan | TwitchChatPinPlan,
          ) => Promise<void>;
        },
    signal?: AbortSignal,
  ): Promise<AutomationPlatformResult> {
    const saved = structuredClone(
      input.kind === "send" ? input.step : input.operation,
    );
    const action = input.kind === "send" ? "send" : "announcement";
    const scopes: readonly [string, ...string[]] =
      input.kind === "send"
        ? input.step.pin
          ? ["user:write:chat", "moderator:manage:chat_messages"]
          : ["user:write:chat"]
        : ["moderator:manage:announcements"];
    const target = this.owner("twitch");
    const targetId = target.authorization.session?.accountId;
    const generation = target.generation;
    const bot = this.owner("twitch-bot");
    const botId =
      saved.twitchSender === "bot" &&
      bot.lifecycle === "open" &&
      bot.connection.status === "connected" &&
      scopes.every((scope) => bot.authorization.session?.scopes.includes(scope))
        ? bot.authorization.session?.accountId
        : undefined;
    const botGeneration = bot.generation;
    let selection: TwitchChatSelection | undefined;
    let delivery: TwitchChatDelivery | undefined;
    const explicit =
      saved.twitchSender !== undefined || saved.twitchFallback !== undefined;
    const current = () =>
      !this.stopping &&
      target.lifecycle === "open" &&
      target.generation === generation &&
      target.connection.status === "connected" &&
      target.authorization.session?.accountId === targetId &&
      ((selection?.sender ?? saved.twitchSender ?? "user") !== "user" ||
        scopes.every((scope) =>
          target.authorization.session?.scopes.includes(scope),
        )) &&
      (botId === undefined ||
        (bot.lifecycle === "open" &&
          bot.generation === botGeneration &&
          bot.connection.status === "connected" &&
          bot.authorization.session?.accountId === botId &&
          scopes.every((scope) =>
            bot.authorization.session?.scopes.includes(scope),
          )));
    const outcome = (state: TwitchModerationDispatch, error?: unknown) =>
      twitchChatFailure(
        action,
        state,
        delivery,
        error,
        explicit ? selection : undefined,
      );
    return this.withAccountOperation({
      provider: "twitch",
      execute: (account, request, check, _dispatch, resetDispatch, context) => {
        const execute = (
          requestBot?: AccountRequest,
          botCheck?: () => void,
        ) => {
          const routing = {
            botAccountId: botId,
            requestBot,
            select: (next: TwitchChatSelection) => {
              selection = next;
              delivery = undefined;
              resetDispatch();
            },
          };
          const checkBoth = () => {
            check();
            botCheck?.();
          };
          return input.kind === "send"
            ? executeTwitchChatSend(
                account,
                saved as TwitchChatStep,
                request,
                checkBoth,
                input.admission,
                routing,
              )
            : executeTwitchChatOperation(
                account,
                saved as Extract<
                  TwitchChatOperation,
                  { type: "chat-announcement" }
                >,
                request,
                checkBoth,
                input.prepare,
                routing,
              );
        };
        return botId === undefined
          ? execute()
          : this.withLiveAccount(
              "twitch-bot",
              (_account, requestBot, botCheck) => execute(requestBot, botCheck),
              {
                signal: context.signal,
                observer: context.observer,
                retainRefresh: true,
                requiredScopes: { all: scopes },
                capturedCurrent: current,
              },
            );
      },
      failure: outcome,
      signal,
      capturedCurrent: current,
      effect: "write",
      matches: (url, init) =>
        new URL(url).pathname ===
          (action === "send"
            ? "/helix/chat/messages"
            : "/helix/chat/announcements") && init.method === "POST",
      project: (state) => outcome(state),
      body: (state, value) => {
        if (
          action === "send" &&
          state.phase === "response" &&
          state.status === 200
        )
          delivery = twitchChatDelivery(value);
        if (
          action === "send" &&
          delivery?.kind === "sent" &&
          selection &&
          targetId &&
          current()
        )
          this.twitchChatContext?.acknowledge({
            accountId: targetId,
            messageId: delivery.messageId,
            senderId: selection.sender_id,
            text: saved.text,
          });
      },
    });
  }
  private twitchChatOperationControl(
    operation: TwitchChatOperation,
    signal?: AbortSignal,
    prepare?: (
      plan: TwitchChatAnnouncementPlan | TwitchChatPinPlan,
    ) => Promise<void>,
  ): Promise<AutomationPlatformResult> {
    if (operation.type === "chat-announcement")
      return this.twitchChatSenderControl(
        { kind: "announcement", operation, prepare },
        signal,
      );
    const saved = structuredClone(operation);
    const action = twitchChatActions[saved.type];
    return this.withAccountOperation({
      provider: "twitch",
      execute: (account, request, check) =>
        executeTwitchChatOperation(account, saved, request, check, prepare),
      failure: (state, error) =>
        twitchChatFailure(action, state, undefined, error),
      signal,
      expectedReadStatus: 200,
      requiredScopes:
        action === "read"
          ? ["moderator:read:chat_messages", "moderator:manage:chat_messages"]
          : ["moderator:manage:chat_messages"],
      ...(platformActionCatalog[operation.type].policy.effect === "read"
        ? { effect: "read" as const }
        : {
            effect: "write" as const,
            matches: (url, init) => {
              const path = new URL(url).pathname;
              return (
                path === "/helix/chat/pins" &&
                (init.method === "PUT" ||
                  init.method === "PATCH" ||
                  init.method === "DELETE")
              );
            },
            project: (state, result) =>
              action === "read"
                ? result
                : twitchChatFailure(action, state, undefined, undefined),
          }),
    });
  }
  private userGroupRepository(): UserGroupHooks {
    if (!this.options.userGroups)
      throw new UserGroupError(
        "failure",
        "User groups are unavailable on this host.",
      );
    return this.options.userGroups;
  }
  userGroups() {
    return this.userGroupRepository().list();
  }
  saveUserGroup(input: LocalUserGroupSave, signal?: AbortSignal) {
    const saved = { ...structuredClone(input), name: input.name.trim() };
    return this.localMutation(
      (check, committing) => {
        committing();
        return this.userGroupRepository().save(saved, () => {
          check();
          return true;
        });
      },
      signal,
      UserGroupError,
      "user group",
    );
  }
  deleteUserGroup(id: string, revision: number, signal?: AbortSignal) {
    return this.localMutation(
      (check, committing) => {
        committing();
        return this.userGroupRepository().delete(id, revision, () => {
          check();
          return true;
        });
      },
      signal,
      UserGroupError,
      "user group",
    );
  }
  private userGroupControl(
    input: UserGroupOperation,
    prepare?: (plan: UserGroupPlan) => Promise<void>,
    signal?: AbortSignal,
    originChain?: readonly string[],
  ): Promise<AutomationPlatformResult> {
    const operation = structuredClone(input);
    let phase: "preparing" | "committing" | "rejected" | "committed" =
      "preparing";
    let committed: AutomationPlatformResult | undefined;
    return this.withAccountOperation({
      provider: operation.provider,
      execute: async (account, request, check) => {
        try {
          const result = await executeUserGroup(
            account,
            operation,
            this.userGroupRepository(),
            request,
            check,
            () => {
              check();
              phase = "committing";
            },
            prepare,
            originChain,
          );
          committed = result;
          phase = "committed";
          return result;
        } catch (error) {
          phase = "rejected";
          throw error;
        }
      },
      failure: (_state, error) => {
        if (phase === "committed" && committed) return committed;
        if (phase === "committing")
          throw new UserGroupError(
            "unknown",
            "The user group change may have committed. Check membership before trying again.",
          );
        throw new UserGroupError(
          "failure",
          error instanceof RequestError
            ? error.message
            : operation.provider === "kick"
              ? "Could not complete the Kick user group action. Check the connection, channel:read for login lookup and user:read for membership details."
              : "Could not complete the user group action.",
        );
      },
      signal,
      expectedReadStatus: 200,
      requiredScopes:
        operation.provider === "kick" && "userLogin" in operation
          ? {
              all:
                operation.type === "user-group-contains"
                  ? ["channel:read", "user:read"]
                  : ["channel:read"],
            }
          : undefined,
      ...(platformActionCatalog[operation.type].policy.effect === "read"
        ? { effect: "read" as const }
        : { effect: "write" as const, matches: () => false }),
    });
  }
  private teamInfoControl(
    operation: TwitchTeamInfoOperation,
    signal?: AbortSignal,
  ): Promise<AutomationPlatformResult> {
    return this.withAccountOperation({
      provider: "twitch",
      effect: platformActionCatalog[operation.type].policy.effect,
      execute: (account, request, check) =>
        executeTwitchTeamInfo(account, operation, request, check),
      failure: (_state, error) => teamInfoFailure(error),
      signal,
      expectedReadStatus: 200,
    });
  }
  private guestStarControl(
    operation: TwitchGuestStarOperation,
    signal?: AbortSignal,
    prepare?: (plan: TwitchGuestStarMutationPlan) => Promise<void>,
  ): Promise<AutomationPlatformResult> {
    const intent = structuredClone(operation);
    const effect = platformActionCatalog[intent.type].policy.effect;
    const owner = this.owner("twitch");
    const accountId = owner.authorization.session?.accountId;
    const clientId = owner.authorization.session?.clientId;
    const generation = owner.generation;
    const current = () =>
      owner.lifecycle === "open" &&
      owner.generation === generation &&
      owner.authorization.session?.accountId === accountId &&
      owner.authorization.session?.clientId === clientId;
    let plan: TwitchGuestStarMutationPlan | undefined;
    let details: TwitchGuestStarSessionDetails | undefined;
    const outcome = (state: TwitchModerationDispatch, error?: unknown) =>
      twitchGuestStarFailure(state, plan, error, details);
    return this.withAccountOperation({
      provider: "twitch",
      execute: (account, request, check) =>
        executeTwitchGuestStar(
          account,
          intent,
          request,
          check,
          (value) => {
            plan = value;
          },
          prepare,
        ),
      failure: outcome,
      signal,
      expectedReadStatus: 200,
      requiredScopes: twitchGuestStarRequiredScopes(intent),
      capturedCurrent: current,
      ...(effect === "read"
        ? { effect: "read" as const }
        : {
            effect: "write" as const,
            matches: (url, init) =>
              matchesTwitchGuestStarMutation(intent, url, init),
            project: (state, result) =>
              effect === "write" ? outcome(state) : result,
            body: (state, value) => {
              if (state.phase === "response" && state.status === 200)
                details = projectTwitchGuestStarMutationDetails(plan, value);
            },
          }),
    });
  }
  private clearChatControl(
    admission: TwitchClearChatAdmission,
    signal?: AbortSignal,
  ): Promise<AutomationPlatformResult> {
    const owner = this.owner("twitch");
    const current = () =>
      admission.kind === "automation" ||
      owner.authorization.session?.accountId === admission.accountId;
    // Reject a delayed review before refreshing the replacement account.
    if (!current())
      return Promise.reject(
        new TwitchClearChatError(
          "failure",
          "Twitch account changed. Review the channel before clearing chat.",
        ),
      );
    let plan: TwitchClearChatPlan | undefined,
      cleared = false;
    return this.withAccountOperation({
      provider: "twitch",
      effect: "write",
      execute: (account, request, check) =>
        executeTwitchClearChat(
          account,
          request,
          check,
          (value) => {
            plan = value;
          },
          admission,
        ),
      failure: clearChatFailure,
      capturedCurrent: current,
      matches: (url, init) =>
        new URL(url).pathname === "/helix/moderation/chat" &&
        init.method === "DELETE",
      signal,
      project: (state) => clearChatFailure(state, undefined),
      observeDispatch: (state) => {
        if (
          state.phase === "response" &&
          state.status === 204 &&
          plan &&
          !cleared
        ) {
          cleared = true;
          try {
            this.options.hooks.clearChat?.(plan.account_id);
          } catch {
            /* A local listener cannot undo a provider acknowledgement. */
          }
        }
      },
      requiredScopes: ["moderator:manage:chat_messages"],
    });
  }
  private tagsControl(
    operation: TwitchTagsOperation,
    signal?: AbortSignal,
    prepare?: (plan: PlatformPreparationPlan) => Promise<void>,
  ): Promise<AutomationPlatformResult> {
    return this.withAccountOperation({
      provider: "twitch",
      effect: platformActionCatalog[operation.type].policy.effect,
      execute: (account, request, check) =>
        executeTwitchTags(account, operation, request, check, prepare),
      failure: tagsFailure,
      matches: (url, init) =>
        new URL(url).pathname === "/helix/channels" && init.method === "PATCH",
      signal,
      project: (state) => tagsFailure(state, undefined),
      expectedReadStatus: 200,
      requiredScopes: ["channel:manage:broadcast"],
    });
  }
  private streamMarkerControl(
    operation: TwitchStreamMarkerOperation,
    signal?: AbortSignal,
    prepare?: (plan: PlatformPreparationPlan) => Promise<void>,
  ): Promise<AutomationPlatformResult> {
    let plan: TwitchStreamMarkerPlan | undefined,
      details: AutomationPlatformResult | undefined;
    return this.withAccountOperation({
      provider: "twitch",
      effect: platformActionCatalog[operation.type].policy.effect,
      execute: (account, request, check) =>
        executeTwitchStreamMarker(
          account,
          operation,
          request,
          check,
          (value) => {
            plan = value;
          },
          prepare,
        ),
      failure: (state, error) => streamMarkerFailure(state, details, error),
      matches: (url, init) =>
        new URL(url).pathname === "/helix/streams/markers" &&
        init.method === "POST",
      signal,
      project: (state) => streamMarkerFailure(state, details, undefined),
      body: (state, value) => {
        if (plan && state.phase === "response" && state.status === 200)
          details = streamMarkerDetails(value, plan);
      },
      requiredScopes: ["channel:manage:broadcast"],
    });
  }
  private categoryControl(
    operation: TwitchCategoryOperation,
    admission: TwitchCategoryAdmission,
    signal?: AbortSignal,
  ): Promise<AutomationPlatformResult> {
    let plan: TwitchCategoryPlan | undefined;
    return this.withAccountOperation({
      provider: "twitch",
      effect: platformActionCatalog[operation.type].policy.effect,
      execute: (account, request, check) =>
        executeTwitchCategory(
          account,
          operation,
          request,
          check,
          (value) => {
            plan = value;
          },
          admission,
        ),
      failure: (state, error) => categoryFailure(state, plan, error),
      matches: (url, init) =>
        new URL(url).pathname === "/helix/channels" && init.method === "PATCH",
      signal,
      project: (state) => categoryFailure(state, plan, undefined),
      expectedReadStatus: 200,
      requiredScopes: ["channel:manage:broadcast"],
    });
  }
  private titleControl(
    operation: TwitchTitleOperation,
    admission: TwitchTitleAdmission,
    signal?: AbortSignal,
  ): Promise<AutomationPlatformResult> {
    return this.withAccountOperation({
      provider: "twitch",
      effect: platformActionCatalog[operation.type].policy.effect,
      execute: (account, request, check) =>
        executeTwitchTitle(account, operation, request, check, admission),
      failure: titleFailure,
      matches: (url, init) =>
        new URL(url).pathname === "/helix/channels" && init.method === "PATCH",
      signal,
      project: (state) => titleFailure(state, undefined),
      requiredScopes: ["channel:manage:broadcast"],
    });
  }
  private rewardRedemptionControl(
    operation: TwitchRewardRedemptionOperation,
    admission: TwitchRewardRedemptionAdmission,
    signal?: AbortSignal,
  ): Promise<AutomationPlatformResult> {
    let plan: TwitchRewardRedemptionPlan | undefined;
    let details: AutomationPlatformResult | undefined;
    return this.withAccountOperation({
      provider: "twitch",
      effect: platformActionCatalog[operation.type].policy.effect,
      execute: (account, request, check) =>
        executeTwitchRewardRedemption(
          account,
          operation,
          request,
          check,
          (value) => {
            plan = value;
          },
          admission,
        ),
      failure: (state, error) => rewardRedemptionFailure(state, details, error),
      matches: (url, init) =>
        new URL(url).pathname ===
          "/helix/channel_points/custom_rewards/redemptions" &&
        init.method === "PATCH",
      signal,
      project: (state) => rewardRedemptionFailure(state, details, undefined),
      body: (state, value) => {
        if (plan && state.phase === "response" && state.status === 200)
          details = rewardRedemptionDetails(value, plan);
      },
    });
  }
  /** Only the command-reserved audience API calls this direct admission path. */
  reservedRewardRedemption(
    operation: TwitchRewardRedemptionOperation,
    signal?: AbortSignal,
  ): Promise<AutomationPlatformResult> {
    return this.rewardRedemptionControl(
      operation,
      { kind: "reserved-direct" },
      signal,
    );
  }
  async hypeTrainObservationStatus() {
    const owner = this.owner("twitch"),
      session = owner.authorization.session;
    if (!session || owner.connection.status !== "connected")
      throw new RequestError(
        "Connect Twitch to inspect Hype Train observations.",
        409,
      );
    if (!this.options.hypeTrainObservations)
      throw new RequestError("Hype Train observations unavailable.", 503);
    const result = await this.options.hypeTrainObservations.status(
      session.accountId,
    );
    if (
      owner.authorization.session !== session ||
      owner.connection.status !== "connected"
    )
      throw new RequestError(
        "Twitch account changed. Refresh observations.",
        409,
      );
    return result;
  }
  resetHypeTrainObservations(
    input: {
      expectedAccountId: string;
      expectedGeneration: string | null;
      scope?: "account" | "all";
      confirmed: true;
    },
    signal?: AbortSignal,
  ) {
    const captured = structuredClone(input),
      owner = this.owner("twitch"),
      session = owner.authorization.session;
    if (
      !session ||
      owner.connection.status !== "connected" ||
      session.accountId !== captured.expectedAccountId
    )
      throw new RequestError(
        "Twitch account changed. Refresh observations.",
        409,
      );
    const hooks = this.options.hypeTrainObservations;
    if (!hooks)
      throw new RequestError("Hype Train observations unavailable.", 503);
    return this.localMutation(
      (check, committing) => {
        committing();
        return hooks.reset(
          session.accountId,
          captured.expectedGeneration,
          () => {
            check();
            return (
              owner.authorization.session === session &&
              owner.connection.status === "connected"
            );
          },
          captured.scope ?? "account",
        );
      },
      signal,
      HypeTrainResetError,
      "Hype Train observation reset",
    );
  }
  private counterRepository(): RewardCounterHooks {
    if (!this.options.rewardCounters)
      throw new RequestError(
        "Reward counters are unavailable on this host.",
        503,
      );
    return this.options.rewardCounters;
  }
  private needsTwitchNotificationMetadata(accountId: string): boolean {
    const selected = this.options.hooks.eventDemand?.events(
      "twitch",
      accountId,
    );
    return (
      selected?.type === "all" ||
      (selected?.type === "events" &&
        (selected.events.has("") ||
          [...selected.events].some(isSelectedIrcMetadataEvent)))
    );
  }
  twitchNotificationMetadataStatus(): TwitchIrcMetadataStatus {
    const owner = this.owner("twitch"),
      accountId = owner.authorization.session?.accountId;
    if (
      !accountId ||
      this.stopping ||
      owner.lifecycle !== "open" ||
      !["connected", "authorizing"].includes(owner.connection.status)
    )
      return { status: "disconnected" };
    if (
      this.options.runEvents === false ||
      !this.needsTwitchNotificationMetadata(accountId)
    )
      return { status: "inactive", accountId };
    if (!owner.authorization.session!.scopes.includes("chat:read"))
      return { status: "missing-permission", accountId };
    const captured = this.notificationMetadata;
    return captured?.accountId === accountId && captured.isCurrent()
      ? captured.resource.status()
      : { status: "connecting", accountId };
  }
  private async retryTwitchPyramidSettings() {
    if (Date.now() < this.pyramidReadDueAt) return;
    const captured = this.pyramids;
    if (!captured?.isCurrent()) {
      this.pyramidReadDueAt = Infinity;
      return;
    }
    try {
      const state = await this.pyramidRepository().read(
        captured.accountId,
        captured.isCurrent,
      );
      if (captured.isCurrent() && this.pyramids === captured)
        this.rememberTwitchPyramid(state, captured.accountId);
    } catch {
      if (captured.isCurrent() && this.pyramids === captured) {
        captured.resource.unavailable();
        this.pyramidReadFailures = Math.min(this.pyramidReadFailures + 1, 5);
        this.pyramidReadDueAt =
          Date.now() + Math.min(30000, 1000 * 2 ** this.pyramidReadFailures);
      }
    }
  }
  private rememberTwitchPyramid(
    state: TwitchPyramidState | undefined,
    accountId = state?.accountId,
  ) {
    this.pyramidReadDueAt = Infinity;
    this.pyramidReadFailures = 0;
    if (
      state &&
      (this.pyramidSettings?.accountId !== state.accountId ||
        this.pyramidSettings.settingsRevision <= state.settingsRevision)
    )
      this.pyramidSettings = state;
    const latest =
      accountId && this.pyramidSettings?.accountId === accountId
        ? this.pyramidSettings
        : state;
    if (
      this.pyramids?.isCurrent() &&
      (latest === undefined || latest.accountId === this.pyramids.accountId)
    )
      this.pyramids.resource.replace(latest);
    return latest;
  }
  private pyramidRepository(): TwitchPyramidHooks {
    if (!this.options.twitchPyramids)
      throw new TwitchPyramidError(
        "failure",
        "Pyramid storage is unavailable on this host.",
      );
    return this.options.twitchPyramids;
  }
  twitchPyramidStatus(signal?: AbortSignal): Promise<TwitchPyramidStatus> {
    const owner = this.owner("twitch");
    if (!owner.authorization.session || owner.connection.status !== "connected")
      return Promise.resolve({ status: "disconnected" });
    const binding = this.captureTwitchSubCounter();
    return this.withAccountOperation({
      provider: "twitch",
      effect: "read",
      execute: async (_account, _request, check) => {
        const current = () => {
          check();
          return binding.isCurrent();
        };
        const state = this.rememberTwitchPyramid(
          await this.pyramidRepository().read(binding.accountId, current),
          binding.accountId,
        );
        check();
        if (!binding.isCurrent())
          throw new TwitchPyramidError(
            "failure",
            "Twitch account changed. Refresh pyramid settings.",
          );
        return state
          ? {
              status: "configured" as const,
              ...state,
              limit: twitchPyramidAccountLimit,
              userLimit: twitchPyramidUserLimit,
              ...(this.pyramids?.isCurrent() &&
              this.pyramids.accountId === binding.accountId
                ? this.pyramids.resource.status()
                : { recognition: "inactive" as const }),
            }
          : {
              status: "unconfigured" as const,
              accountId: binding.accountId,
              limit: twitchPyramidAccountLimit,
              userLimit: twitchPyramidUserLimit,
            };
      },
      failure: (_state, error) => {
        if (error instanceof TwitchPyramidError) throw error;
        throw new TwitchPyramidError(
          "failure",
          "Could not read pyramid settings. Refresh before trying again.",
        );
      },
      signal,
      expectedReadStatus: 200,
      capturedCurrent: binding.isCurrent,
    });
  }
  configureTwitchPyramid(
    input: TwitchPyramidConfigure,
    signal?: AbortSignal,
  ): Promise<TwitchPyramidState> {
    const saved = structuredClone(input),
      binding = this.captureTwitchSubCounter();
    if (saved.accountId !== binding.accountId)
      throw new TwitchPyramidError(
        "failure",
        "Twitch account changed. Refresh pyramid settings.",
      );
    return this.localMutation(
      async (check, committing) => {
        committing();
        const result = await this.pyramidRepository().configure(saved, () => {
          check();
          return binding.isCurrent();
        });
        this.rememberTwitchPyramid(result);
        return result;
      },
      signal,
      TwitchPyramidError,
      "Twitch pyramid settings",
    );
  }
  private subCounterRepository(): TwitchSubCounterHooks {
    if (!this.options.twitchSubCounter)
      throw new TwitchSubCounterError(
        "failure",
        "Twitch sub counter storage is unavailable on this host.",
      );
    return this.options.twitchSubCounter;
  }
  private captureTwitchSubCounter() {
    const owner = this.owner("twitch"),
      session = owner.authorization.session,
      incarnation = owner.connectionIdentity;
    if (
      !session ||
      owner.connection.status !== "connected" ||
      owner.lifecycle !== "open" ||
      this.stopping
    )
      throw new TwitchSubCounterError(
        "failure",
        "Connect Twitch before using its local sub counter.",
      );
    return {
      accountId: session.accountId,
      isCurrent: () =>
        !this.stopping &&
        owner.lifecycle === "open" &&
        owner.connection.status === "connected" &&
        owner.connectionIdentity === incarnation &&
        owner.authorization.session?.accountId === session.accountId &&
        owner.authorization.session?.clientId === session.clientId,
    };
  }
  twitchSubCounterStatus(
    signal?: AbortSignal,
  ): Promise<TwitchSubCounterStatus> {
    const owner = this.owner("twitch");
    if (!owner.authorization.session || owner.connection.status !== "connected")
      return Promise.resolve({
        status: "disconnected",
        limit: twitchSubCounterAccountLimit,
      });
    const binding = this.captureTwitchSubCounter();
    return this.withAccountOperation({
      provider: "twitch",
      effect: "read",
      execute: async (_account, _request, check) => {
        const current = () => {
          check();
          return binding.isCurrent();
        };
        const state = await this.subCounterRepository().read(
          binding.accountId,
          current,
        );
        check();
        if (!binding.isCurrent())
          throw new TwitchSubCounterError(
            "failure",
            "Twitch account changed. Refresh the sub counter.",
          );
        return state
          ? {
              status: "configured" as const,
              ...state,
              limit: twitchSubCounterAccountLimit,
            }
          : {
              status: "unconfigured" as const,
              accountId: binding.accountId,
              limit: twitchSubCounterAccountLimit,
            };
      },
      failure: (_state, error) => {
        if (error instanceof TwitchSubCounterError) throw error;
        throw new TwitchSubCounterError(
          "failure",
          "Could not read the Twitch sub counter. Refresh before trying again.",
        );
      },
      signal,
      expectedReadStatus: 200,
      capturedCurrent: binding.isCurrent,
    });
  }
  configureTwitchSubCounter(
    input: TwitchSubCounterConfigure,
    signal?: AbortSignal,
  ): Promise<TwitchSubCounterState> {
    const saved = structuredClone(input),
      binding = this.captureTwitchSubCounter();
    if (saved.accountId !== binding.accountId)
      throw new TwitchSubCounterError(
        "failure",
        "Twitch account changed. Refresh before configuring its sub counter.",
      );
    return this.localMutation(
      (check, committing) => {
        committing();
        return this.subCounterRepository().configure(saved, () => {
          check();
          return binding.isCurrent();
        });
      },
      signal,
      TwitchSubCounterError,
      "Twitch sub counter",
    );
  }
  powerUps(accountId: string, manageableOnly: boolean, signal: AbortSignal) {
    return this.withAccountOperation({
      provider: "twitch",
      effect: "read",
      signal,
      expectedReadStatus: 200,
      requiredScopes: twitchCustomPowerUpReadScopes,
      execute: async (account, request, check) => {
        if (account.accountId !== accountId)
          throw new RequestError(
            "The connected Twitch account changed. Refresh power-ups.",
            409,
          );
        const rows = await loadPowerUps(
          accountId,
          request,
          check,
          manageableOnly,
        );
        return { powerUps: rows.map(({ id, title }) => ({ id, title })) };
      },
      failure: (_, error) => {
        if (error instanceof RequestError) throw error;
        throw new RequestError(
          "Cannot load custom power-ups for this broadcaster.",
          502,
        );
      },
    });
  }
  async rewardCounters(
    provider: RewardCounterProvider,
  ): Promise<RewardCounterList> {
    const records = await this.counterRepository().list();
    const owner = this.owner(rewardAccountProvider(provider));
    const current =
      owner.connection.status === "connected" && owner.authorization.session
        ? { provider, accountId: owner.authorization.session.accountId }
        : null;
    return {
      records: records.filter((row) => row.provider === provider),
      counterCount: records.length,
      current,
      canEdit: current !== null,
      limit: 256,
      userLimit: 10000,
      userCount: records.reduce((sum, row) => sum + row.userCount, 0),
    };
  }
  saveRewardCounter(
    input: RewardCounterSave,
    signal?: AbortSignal,
  ): Promise<RewardCounter> {
    const saved = structuredClone(input);
    const owner = this.owner(
        rewardAccountProvider(saved.expectedIdentity.provider),
      ),
      session = owner.authorization.session;
    if (
      !session ||
      owner.connection.status !== "connected" ||
      session.accountId !== saved.expectedIdentity.accountId
    )
      throw new RequestError(
        "Account changed. Refresh counters before saving.",
        409,
      );
    return this.localMutation((check, committing) => {
      committing();
      return this.counterRepository().save(
        {
          ...saved,
          provider: saved.expectedIdentity.provider,
          accountId: session.accountId,
        },
        () => {
          check();
          return (
            owner.authorization.session === session &&
            owner.connection.status === "connected"
          );
        },
      );
    }, signal);
  }
  forgetRewardCounter(
    id: string,
    revision: number,
    signal?: AbortSignal,
  ): Promise<{ forgotten: true }> {
    return this.localMutation((check, committing) => {
      committing();
      return this.counterRepository().forget(id, revision, () => {
        check();
        return true;
      });
    }, signal);
  }
  private async localMutation<T>(
    execute: (check: () => void, committing: () => void) => Promise<T>,
    signal?: AbortSignal,
    ErrorType: typeof RewardCounterError = RewardCounterError,
    resource = "counter",
  ): Promise<T> {
    let phase:
      | { kind: "preparing" | "committing" | "rejected" }
      | { kind: "committed"; value: T } = { kind: "preparing" };
    const controller = new AbortController();
    const failure = (error: unknown): T => {
      if (phase.kind === "committed") return phase.value;
      if (phase.kind === "committing")
        throw new ErrorType(
          "unknown",
          `The ${resource} change may have committed. Refresh before trying again.`,
        );
      if (error instanceof RequestError) {
        if (ErrorType === RewardCounterError || error instanceof ErrorType)
          throw error;
        throw new ErrorType("failure", error.message);
      }
      throw new ErrorType(
        "failure",
        `The ${resource} change did not complete. Refresh before trying again.`,
      );
    };
    let stop!: () => void;
    const interrupted = new Promise<T>((resolve, reject) => {
      stop = () => {
        controller.abort();
        try {
          resolve(failure(controller.signal.reason));
        } catch (error) {
          reject(error);
        }
      };
    });
    const check = () => {
      if (controller.signal.aborted || this.stopping)
        throw new RequestError(
          `Local ${resource} request canceled or host closing.`,
          409,
        );
    };
    signal?.addEventListener("abort", stop, { once: true });
    if (signal?.aborted) stop();
    const timer = setTimeout(stop, 20000);
    try {
      const work = this.holdModeration(
        async () => {
          check();
          try {
            const value = await execute(check, () => {
              check();
              phase = { kind: "committing" };
            });
            phase = { kind: "committed", value };
            return value;
          } catch (error) {
            phase = { kind: "rejected" };
            throw error;
          }
        },
        (message) => new ErrorType("failure", message),
      );
      return await Promise.race([work, interrupted]);
    } catch (error) {
      return failure(error);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
    }
  }
  private groupRepository(): RewardGroupHooks {
    if (!this.options.rewardGroups)
      throw new RequestError(
        "Reward groups are unavailable on this host.",
        503,
      );
    return this.options.rewardGroups;
  }
  async rewardGroups(
    provider: RewardCounterProvider,
  ): Promise<RewardGroupList> {
    const records = await this.groupRepository().list();
    const owner = this.owner(rewardAccountProvider(provider));
    const session = owner.authorization.session;
    const current =
      owner.connection?.status === "connected" && session
        ? { provider, accountId: session.accountId, clientId: session.clientId }
        : null;
    return {
      records: records.filter((row) => row.provider === provider),
      groupCount: records.length,
      current,
      canEdit: current !== null,
      limit: 256,
      memberLimit: 50,
    };
  }
  rewardGroup(id: string): Promise<RewardGroup> {
    return this.groupRepository().get(id);
  }
  forgetRewardGroup(
    id: string,
    revision: number,
  ): Promise<{ forgotten: true }> {
    return this.groupRepository().forget(id, revision);
  }
  async saveRewardGroup(
    input: RewardGroupSave,
    signal?: AbortSignal,
  ): Promise<RewardGroup> {
    const saved = structuredClone(input);
    const provider = saved.expectedIdentity.provider;
    const owner = this.owner(rewardAccountProvider(provider)),
      session = owner.authorization.session;
    if (
      !session ||
      owner.connection.status !== "connected" ||
      session.accountId !== saved.expectedIdentity.accountId ||
      session.clientId !== saved.expectedIdentity.clientId
    )
      throw new RequestError(
        "Account or application changed. Refresh groups before saving.",
        409,
      );
    return this.localMutation(
      (check, committing) => {
        committing();
        return this.groupRepository().save(
          {
            ...saved,
            provider,
            accountId: session.accountId,
            clientId: session.clientId,
          },
          () => {
            check();
            return (
              owner.authorization.session === session &&
              owner.connection.status === "connected"
            );
          },
        );
      },
      signal,
      RewardGroupError,
      "reward group",
    );
  }
  private baselineRepository(): RewardBaselineHooks {
    const repo = this.options.rewardBaselines;
    if (!repo)
      throw new RequestError(
        "Reward baselines are unavailable on this host.",
        503,
      );
    return repo;
  }
  async rewardBaselines(): Promise<TwitchRewardBaselineList> {
    const records = await this.baselineRepository().list();
    const owner = this.owner("twitch"),
      session = owner.authorization.session;
    const connected =
      owner.connection?.status === "connected" && !!session && !this.stopping;
    return {
      records,
      current: connected
        ? { accountId: session.accountId, clientId: session.clientId }
        : null,
      canCapture:
        connected &&
        session.scopes.some(
          (scope) =>
            scope === "channel:read:redemptions" ||
            scope === "channel:manage:redemptions",
        ),
      limit: 256,
    };
  }
  rewardBaseline(id: string, revision: number): Promise<TwitchRewardBaseline> {
    return this.baselineRepository().get(id, revision);
  }
  forgetRewardBaseline(
    id: string,
    revision: number,
  ): Promise<{ forgotten: true }> {
    return this.baselineRepository().forget(id, revision);
  }
  captureRewardBaseline(
    input: TwitchRewardBaselineCapture,
    signal?: AbortSignal,
  ): Promise<TwitchRewardBaseline> {
    let captureState:
      | { phase: "reading" | "committing" | "rejected" }
      | { phase: "committed"; value: TwitchRewardBaseline } = {
      phase: "reading",
    };
    return this.withAccountOperation({
      provider: "twitch",
      effect: "write",
      execute: async (account, request, check) => {
        const clientId = this.owner("twitch").authorization.session!.clientId;
        if (
          input.expectedIdentity.accountId !== account.accountId ||
          input.expectedIdentity.clientId !== clientId
        )
          throw new TwitchRewardBaselineError(
            "failure",
            "The Twitch account or application changed. Refresh baselines before capturing.",
          );
        const current = () => {
          check();
          if (this.owner("twitch").authorization.session?.clientId !== clientId)
            throw new Error("Twitch application changed.");
        };
        const settings = await readTwitchRewardBaseline(
          account,
          input.rewardId,
          request,
          current,
        );
        current();
        captureState = { phase: "committing" };
        try {
          const value = await this.baselineRepository().capture(
            {
              accountId: account.accountId!,
              clientId,
              rewardId: input.rewardId,
              settings,
              expected: input.expected,
            },
            this.currentCheck(current),
          );
          captureState = { phase: "committed", value };
          return value;
        } catch (error) {
          captureState = { phase: "rejected" };
          throw error;
        }
      },
      failure: (_state, error) => {
        if (captureState.phase === "committed") return captureState.value;
        if (captureState.phase === "committing")
          throw new TwitchRewardBaselineError(
            "unknown",
            "Baseline capture may have committed. Refresh baselines to check the outcome before trying again.",
          );
        return rewardBaselineFailure(error);
      },
      matches: () => false,
      signal,
      expectedReadStatus: 200,
      requiredScopes: [
        "channel:read:redemptions",
        "channel:manage:redemptions",
      ],
    });
  }
  /** Only the command-reserved audience API calls this direct admission path. */
  reservedClipCreate(
    operation: PlatformOperation<"twitch", "clip-create">,
    signal?: AbortSignal,
  ): Promise<AutomationPlatformResult> {
    return this.clipCreateControl(
      operation,
      { kind: "reserved-direct" },
      signal,
    );
  }
  private clipCreateControl(
    operation: PlatformOperation<"twitch", "clip-create">,
    admission: TwitchClipCreateAdmission,
    signal?: AbortSignal,
  ): Promise<AutomationPlatformResult> {
    const observation = clipCreationObservation();
    const confirmation = new AbortController();
    let confirmationTimer: ReturnType<typeof setTimeout> | undefined;
    let settled = false;
    return this.withAccountOperation({
      provider: "twitch",
      effect: platformActionCatalog[operation.type].policy.effect,
      execute: (account, request, check) =>
        executeTwitchClipCreate(
          account,
          operation,
          request,
          check,
          observation,
          admission,
        ),
      failure: (state, error) => clipCreationFailure(state, observation, error),
      matches: (url, init) =>
        new URL(url).pathname === "/helix/clips" && init.method === "POST",
      signal: signal
        ? AbortSignal.any([signal, confirmation.signal])
        : confirmation.signal,
      body: (_state, value) => clipCreationBody(value, observation),
      expectedReadStatus: 200,
      observeDispatch: (state) => {
        observeClipCreation(state, observation);
        if (
          state.phase === "response" &&
          state.status === 202 &&
          !confirmationTimer &&
          !settled
        )
          confirmationTimer = setTimeout(() => confirmation.abort(), 15000);
      },
      requiredScopes: ["clips:edit"],
    }).finally(() => {
      settled = true;
      if (confirmationTimer) clearTimeout(confirmationTimer);
    });
  }
  youtubeUserHistory() {
    if (!this.options.youtubeUsers)
      return Promise.reject(
        new RequestError(
          "YouTube user history is unavailable on this host.",
          503,
        ),
      );
    return this.options.youtubeUsers.status();
  }
  forgetYoutubeUsers(input: YoutubeKnownUsersForget, signal?: AbortSignal) {
    const intent = structuredClone(input);
    return this.localMutation(
      (check, committing) => {
        if (!this.options.youtubeUsers)
          throw new RequestError(
            "YouTube user history is unavailable on this host.",
            503,
          );
        committing();
        return this.options.youtubeUsers.forget(intent, () => {
          check();
          return true;
        });
      },
      signal,
      YoutubeUserHistoryError,
      "YouTube user history",
    );
  }
  captureYoutubePresence() {
    const owner = this.owner("youtube"),
      accountId = owner.authorization.session?.accountId,
      broadcastId = owner.videoId,
      chatId = owner.chatId,
      workerCurrent = this.youtubeIntake.captureCurrent();
    if (
      !accountId ||
      !broadcastId ||
      !chatId ||
      !workerCurrent?.() ||
      !this.firstWordsConnected("youtube", accountId)
    )
      return {
        status: "unavailable" as const,
        reason:
          "Connect YouTube and select an active live chat before collecting present viewers.",
      };
    if (
      !youtubeSupportReadScopes.some((scope) =>
        owner.authorization.session?.scopes.includes(scope),
      )
    )
      return {
        status: "unavailable" as const,
        reason:
          "Reconnect YouTube with read permission before collecting present viewers.",
      };
    const binding = this.captureFirstWords("youtube");
    return {
      status: "ready" as const,
      accountId,
      broadcastId,
      healthy: false as const,
      isCurrent: () => {
        const current = this.owner("youtube");
        return (
          binding.isCurrent() &&
          workerCurrent() &&
          current.videoId === broadcastId &&
          current.chatId === chatId &&
          youtubeSupportReadScopes.some((scope) =>
            current.authorization.session?.scopes.includes(scope),
          )
        );
      },
    };
  }
  twitchUserHistory() {
    if (!this.options.twitchUsers)
      return Promise.reject(
        new RequestError(
          "Twitch user history is unavailable on this host.",
          503,
        ),
      );
    return this.options.twitchUsers.status();
  }
  forgetTwitchUsers(input: TwitchKnownUsersForget, signal?: AbortSignal) {
    const intent = structuredClone(input);
    return this.localMutation(
      (check, committing) => {
        if (!this.options.twitchUsers)
          throw new RequestError(
            "Twitch user history is unavailable on this host.",
            503,
          );
        committing();
        return this.options.twitchUsers.forget(intent, () => {
          check();
          return true;
        });
      },
      signal,
      TwitchUserSelectionError,
      "Twitch user history",
    );
  }
  readTwitchChatters(
    accountId: string,
    current: () => boolean,
    signal?: AbortSignal,
  ): Promise<TwitchChattersSnapshot> {
    const capture = (() => {
      try {
        return this.captureFirstWords("twitch");
      } catch {
        throw new TwitchUserSelectionError(
          "failure",
          "Connect Twitch before reading chat connections.",
        );
      }
    })();
    if (capture.accountId !== accountId)
      throw new TwitchUserSelectionError(
        "failure",
        "Twitch account changed before reading chat connections.",
      );
    return this.withAccountOperation(
      {
        provider: "twitch",
        effect: "read",
        execute: (account, request, check, _dispatch, _reset, context) => {
          if (account.accountId !== accountId)
            throw new TwitchUserSelectionError(
              "failure",
              "Twitch account changed before reading chat connections.",
            );
          return collectTwitchChatters({
            accountId,
            purpose: "audience",
            request,
            check,
            signal: context.signal,
          });
        },
        failure: (_state, error) => twitchUserSelectionFailure(error),
        signal,
        expectedReadStatus: 200,
        requiredScopes: ["moderator:read:chatters"],
        capturedCurrent: () => capture.isCurrent() && current(),
      },
      twitchAudienceDurationMs,
    );
  }
  kickUserHistory() {
    if (!this.options.kickUsers)
      return Promise.reject(
        new RequestError("Kick user history is unavailable on this host.", 503),
      );
    return this.options.kickUsers.status();
  }
  forgetKickUsers(input: KickKnownUsersForget, signal?: AbortSignal) {
    const intent = structuredClone(input);
    return this.localMutation(
      (check, committing) => {
        if (!this.options.kickUsers)
          throw new RequestError(
            "Kick user history is unavailable on this host.",
            503,
          );
        committing();
        return this.options.kickUsers.forget(intent, () => {
          check();
          return true;
        });
      },
      signal,
      KickRandomUsersError,
      "Kick user history",
    );
  }

  private makeAutomationControls() {
    const guest = this.guestStarControl.bind(this);
    const twitchChat = this.twitchChatOperationControl.bind(this);
    const userGroup = (
      operation: UserGroupOperation,
      signal?: AbortSignal,
      prepare?: Prepare,
      source?: ControlSource,
    ) =>
      this.userGroupControl(
        operation,
        prepare,
        signal,
        source?.kind === "automation" ? source.originChain : undefined,
      );
    const groups = {
      "user-group-add": userGroup,
      "user-group-remove": userGroup,
      "user-group-contains": userGroup,
    };
    const reset = this.resetRewardCounter.bind(this);
    const counters = {
      "reward-counter-reset": reset,
      "reward-user-counters-reset": reset,
    };
    const kickReward = this.kickControls.reward.bind(this.kickControls);
    const kickChannel = this.kickControls.channel.bind(this.kickControls);
    const inventory = new AccountInventory(
      (provider) => this.owner(provider),
      (opts) => this.withAccountOperation(opts),
      () => this.youtubeBroadcastMonitoringStatus(),
    );
    const list = inventory.read.bind(inventory);
    const kickUser = this.kickUserInfo.bind(this);
    const twitchUser = this.twitchUserInfo.bind(this);
    const twitchSelect = this.selectTwitchUsers.bind(this);
    const ads = this.twitchAdControl.bind(this);
    const tags = this.tagsControl.bind(this);
    const rewardManage = this.rewardManagementControl.bind(this);
    const rewardGroup = this.rewardGroupControl.bind(this);
    const rewardText = this.rewardTextControl.bind(this);
    const rewardUpdate = (
      operation: TwitchRewardUpdateOperation,
      signal?: AbortSignal,
      prepare?: Prepare,
    ) =>
      this.rewardUpdateControl(
        operation,
        { kind: "automation", prepare },
        signal,
      );
    const metadata = this.youtubeMetadataControl.bind(this);
    const actors = actingAccountControls({
      account: (key) => this.owner(key),
      stopping: () => this.stopping,
      execute: (options) => this.withAccountOperation(options),
      supersede: (id, target, check) =>
        this.supersedeRestoration(id, target, check),
      cleared: (id) => this.options.hooks.clearChat?.(id),
    });
    return bindPlatformControls({
      youtube: {
        ...actors,
        ...groups,
        "poll-create": (operation, signal) =>
          this.youtubeControls.chatWrite(operation, signal),
        "poll-end": (operation, signal) =>
          this.youtubeControls.chatWrite(operation, signal),
        moderate: (operation, signal) =>
          this.youtubeControls.moderation(operation, signal),
        title: metadata,
        category: metadata,
        description: metadata,
        "title-description": metadata,
        "broadcaster-info-get": this.youtubeBroadcasterInfo.bind(this),
        "viewer-resolve": list,
        "youtube-broadcasts-list": list,
        "youtube-broadcast-update": this.youtubeControls.updateBroadcast.bind(
          this.youtubeControls,
        ),
      },
      kick: {
        ...actors,
        ...groups,
        ...counters,
        "random-users-get": this.selectKickUsers.bind(this),
        "user-info-get": kickUser,
        "viewer-resolve": list,
        "reward-list": list,
        "broadcaster-info-get": kickUser,
        title: kickChannel,
        category: kickChannel,
        moderate: (operation, signal) =>
          this.kickControls.ban(operation, signal),
        "reward-create": kickReward,
        "reward-update": kickReward,
        "reward-get-info": kickReward,
        "reward-configure": kickReward,
        "reward-group-enabled": kickReward,
        "reward-group-paused": kickReward,
        "reward-redemption": (operation, signal) =>
          this.withLiveAccount(
            "kick",
            (account, request) =>
              executeKickRedemption(account, operation, request),
            { signal },
          ),
      },
      twitch: {
        ...actors,
        ...groups,
        ...counters,
        "reward-counter-get": this.viewerCounter.bind(this),
        "reward-viewers-list": this.viewerCounter.bind(this),
        "reward-viewer-reset": this.viewerCounter.bind(this),
        "twitch-bot-identity-get": async () => {
          const bot = this.owner("twitch-bot"),
            session = bot.authorization.session;
          if (
            !this.stopping &&
            bot.lifecycle === "open" &&
            bot.connection.status === "connected" &&
            session &&
            bot.connection.accountId === session.accountId
          )
            return {
              connected: true,
              accountId: session.accountId,
              displayName: session.displayName,
            };
          return { connected: false, accountId: "", displayName: "" };
        },
        ...makeTwitchOperations({
          execute: (options) => this.withAccountOperation(options),
          moderatorRestorations: this.options.moderatorRestorations,
          current: (check) => this.currentCheck(check),
          supersede: (accountId, targetId, check) =>
            this.supersedeRestoration(accountId, targetId, check),
          changed: () => this.restorationChanged(),
        }),
        "chat-clear": (_, signal, prepare) =>
          this.clearChatControl({ kind: "automation", prepare }, signal),
        "tag-set": tags,
        "tag-clear": tags,
        "tag-add": tags,
        "tag-remove": tags,
        "stream-marker-create": this.streamMarkerControl.bind(this),
        "reward-configure": this.configureReward.bind(this),
        "power-up-group-enabled": rewardGroup,
        "power-up-group-paused": rewardGroup,
        "power-up-counter-reset": reset,
        "power-up-user-counters-reset": reset,
        "reward-group-enabled": rewardGroup,
        "reward-group-paused": rewardGroup,
        "reward-update-details": rewardUpdate,
        "reward-update": rewardUpdate,
        "reward-title": rewardText,
        "reward-prompt": rewardText,
        "reward-create": rewardManage,
        "reward-delete": rewardManage,
        "reward-duplicate": rewardManage,
        "reward-redemption": (operation, signal, prepare) =>
          this.rewardRedemptionControl(
            operation,
            { kind: "automation", prepare },
            signal,
          ),
        "guest-star-session-create": guest,
        "guest-star-session-end": guest,
        "guest-star-invite-send": guest,
        "guest-star-invite-delete": guest,
        "guest-star-slot-delete": guest,
        "guest-star-slot-update": guest,
        "guest-star-slot-settings-update": guest,
        "guest-star-settings-update": guest,
        "guest-star-settings-get": guest,
        "guest-star-session-get": guest,
        "guest-star-invites-get": guest,
        "guest-star-slot-assign": guest,
        "chat-announcement": twitchChat,
        "chat-pin-get": twitchChat,
        "chat-pin": twitchChat,
        "chat-pin-update": twitchChat,
        "chat-pin-remove": twitchChat,
        "present-user-get": twitchSelect,
        "random-users-get": twitchSelect,
        "broadcaster-info-get": twitchUser,
        "user-info-get": twitchUser,
        "viewer-resolve": list,
        "reward-list": list,
        "twitch-roster-list": list,
        "team-info-get": this.teamInfoControl.bind(this),
        "latest-subscriber-get": this.latestSubscriber.bind(this),
        "sub-counter-get": this.getSubCounter.bind(this),
        "sub-counter-set": this.setSubCounter.bind(this),
        "ad-schedule": ads,
        "preroll-free-time": ads,
        "ad-snooze": ads,
        commercial: ads,
        title: (operation, signal, prepare) =>
          this.titleControl(operation, { kind: "automation", prepare }, signal),
        category: (operation, signal, prepare) =>
          this.categoryControl(
            operation,
            { kind: "automation", prepare },
            signal,
          ),
        "clip-download-urls-get": this.clipDownloads.bind(this),
        "clip-create": (operation, signal, prepare) =>
          this.clipCreateControl(
            operation,
            { kind: "automation", prepare },
            signal,
          ),
      },
    });
  }
  private getSubCounter(
    _operation: PlatformOperation<"twitch", "sub-counter-get">,
    signal?: AbortSignal,
  ): Promise<AutomationPlatformResult> {
    const binding = this.captureTwitchSubCounter();
    return this.withAccountOperation({
      provider: "twitch",
      effect: "read",
      execute: (_account, _request, check) =>
        executeTwitchSubCounterGet(
          binding.accountId,
          this.subCounterRepository(),
          () => {
            check();
            if (!binding.isCurrent())
              throw new TwitchSubCounterError(
                "failure",
                "Twitch account changed before reading its sub counter.",
              );
          },
        ),
      failure: (_state, error) => {
        if (error instanceof TwitchSubCounterError) throw error;
        throw new TwitchSubCounterError(
          "failure",
          "Could not read the Twitch sub counter. Configure it in Connections and try again.",
        );
      },
      signal,
      expectedReadStatus: 200,
      capturedCurrent: binding.isCurrent,
    });
  }
  private setSubCounter(
    operation: PlatformOperation<"twitch", "sub-counter-set">,
    signal?: AbortSignal,
    prepare?: Prepare,
  ): Promise<AutomationPlatformResult> {
    const selected = structuredClone(operation),
      binding = this.captureTwitchSubCounter();
    return this.localMutation(
      (check, committing) =>
        executeTwitchSubCounterSet(
          binding.accountId,
          selected,
          this.subCounterRepository(),
          () => {
            check();
            if (!binding.isCurrent())
              throw new TwitchSubCounterError(
                "failure",
                "Twitch account changed before setting its sub counter.",
              );
          },
          committing,
          prepare,
        ),
      signal,
      TwitchSubCounterError,
      "Twitch sub counter",
    );
  }
  private selectTwitchUsers(
    operation: PlatformOperation<
      "twitch",
      "present-user-get" | "random-users-get"
    >,
    signal?: AbortSignal,
    prepare?: Prepare,
  ): Promise<AutomationPlatformResult> {
    const intent = structuredClone(operation);
    const capture = (() => {
      try {
        return this.captureFirstWords("twitch");
      } catch {
        throw new TwitchUserSelectionError(
          "failure",
          "Connect Twitch before selecting remembered or present users.",
        );
      }
    })();
    const usesPresence =
      intent.type === "present-user-get" || intent.presentOnly;
    const requiredScopes = usesPresence
      ? ([
          intent.mode === "live" ? "moderator:read:chatters" : "user:read:chat",
        ] as const)
      : undefined;
    return this.withAccountOperation({
      provider: "twitch",
      effect: "read",
      execute: (account, request, check, _dispatch, _reset, context) => {
        const users = this.options.twitchUsers;
        if (!prepare || !users)
          throw new TwitchUserSelectionError(
            "failure",
            "Run user selection as an automation on a host with Twitch user history.",
          );
        return executeTwitchUserSelection(
          account,
          intent,
          (...args) => users.select(...args),
          (accountId, current) =>
            collectTwitchChatters({
              accountId,
              request,
              signal: context.signal,
              check: () => {
                check();
                if (!current())
                  throw new TwitchUserSelectionError(
                    "failure",
                    "Twitch user selection changed before the complete list was read.",
                  );
              },
            }),
          check,
          prepare,
          request,
        );
      },
      failure: (_state, error) => twitchUserSelectionFailure(error),
      signal,
      expectedReadStatus: 200,
      requiredScopes,
      capturedCurrent: capture.isCurrent,
    });
  }
  private selectKickUsers(
    operation: PlatformOperation<"kick", "random-users-get">,
    signal?: AbortSignal,
    prepare?: Prepare,
  ): Promise<AutomationPlatformResult> {
    const count = resolveKickUserCount(operation.count);
    if (!count)
      throw new KickRandomUsersError(
        "failure",
        "Enter a whole user count from 1 to 100.",
      );
    const intent = { ...structuredClone(operation), count };
    const capture = (() => {
      try {
        return this.captureFirstWords("kick");
      } catch {
        throw new KickRandomUsersError(
          "failure",
          "Connect Kick before selecting remembered users.",
        );
      }
    })();
    return this.withAccountOperation({
      provider: "kick",
      effect: "read",
      execute: async (_account, _request, check) => {
        if (!prepare || !this.options.kickUsers)
          throw new KickRandomUsersError(
            "failure",
            "Run random user selection as an automation on a host with Kick user history.",
          );
        check();
        const selected = Schema.decodeUnknownSync(KickRandomUsersPlanSchema)(
          await this.options.kickUsers.select(
            capture.accountId,
            intent,
            Date.now(),
            () => {
              check();
              return capture.isCurrent();
            },
          ),
        );
        if (
          selected.account_id !== capture.accountId ||
          selected.requested_count !== count
        )
          throw new KickRandomUsersError(
            "failure",
            "Kick user selection returned a different account or count.",
          );
        const result = decodeKickRandomUsersResult(
          selected.users,
          selected.pool_size,
        );
        check();
        await prepare(structuredClone(selected));
        check();
        return result;
      },
      failure: (_state, error) => kickRandomUsersFailure(error),
      signal,
      requiredScopes: intent.presentOnly ? ["events:subscribe"] : undefined,
      capturedCurrent: capture.isCurrent,
    });
  }
  private youtubeBroadcasterInfo(
    _operation: PlatformOperation<"youtube", "broadcaster-info-get">,
    signal?: AbortSignal,
  ): Promise<AutomationPlatformResult> {
    const owner = this.owner("youtube");
    const accountId = owner.authorization.session?.accountId;
    const generation = owner.generation;
    const videoId = owner.videoId;
    const target = this.youtubeTarget;
    const current = () =>
      owner.lifecycle === "open" &&
      owner.generation === generation &&
      owner.authorization.session?.accountId === accountId &&
      owner.videoId === videoId &&
      this.youtubeTarget === target;
    return this.withAccountOperation({
      provider: "youtube",
      effect: "read",
      execute: (account, request, check) =>
        executeYoutubeBroadcasterInfo(
          account,
          request,
          check,
          videoId !== undefined && accountId !== undefined
            ? { status: "available", accountId, broadcastId: videoId }
            : { status: "unavailable" },
        ),
      failure: (_state, error) => youtubeUserInfoFailure(error),
      signal,
      expectedReadStatus: 200,
      requiredScopes: [
        "https://www.googleapis.com/auth/youtube.readonly",
        "https://www.googleapis.com/auth/youtube.force-ssl",
      ],
      capturedCurrent: current,
    });
  }
  private kickUserInfo(
    operation: PlatformOperation<
      "kick",
      "broadcaster-info-get" | "user-info-get"
    >,
    signal?: AbortSignal,
  ): Promise<AutomationPlatformResult> {
    const intent = structuredClone(operation);
    const owner = this.owner("kick");
    const identity = owner.authorization.session;
    const incarnation = owner.connectionIdentity;
    const current = () =>
      owner.authorization.session?.accountId === identity?.accountId &&
      owner.authorization.session?.clientId === identity?.clientId &&
      owner.lifecycle === "open" &&
      owner.connectionIdentity === incarnation;
    return this.withAccountOperation({
      provider: "kick",
      effect: "read",
      execute: (account, request, check) =>
        executeKickUserInfo(account, intent, request, check),
      failure: (_state, error) => kickUserInfoFailure(error),
      signal,
      expectedReadStatus: 200,
      requiredScopes: { all: ["channel:read", "user:read"] },
      capturedCurrent: current,
    });
  }
  private latestSubscriber(
    _operation: PlatformOperation<"twitch", "latest-subscriber-get">,
    signal?: AbortSignal,
  ): Promise<AutomationPlatformResult> {
    const observation = latestSubscriberObservation();
    const owner = this.owner("twitch");
    const identity = owner.authorization.session;
    const incarnation = owner.connectionIdentity;
    let required: readonly string[] | undefined;
    const current = () =>
      owner.authorization.session?.accountId === identity?.accountId &&
      owner.authorization.session?.clientId === identity?.clientId &&
      owner.lifecycle === "open" &&
      owner.connectionIdentity === incarnation;
    return this.withAccountOperation({
      provider: "twitch",
      effect: "read",
      execute: (account, request, check) =>
        executeTwitchLatestSubscriber(account, request, check, observation, {
          current,
          scopes: () => owner.authorization.session?.scopes ?? [],
          select: (scopes) => {
            required = scopes;
          },
          ...(this.options.twitchLatestSubscriber
            ? { latest: this.options.twitchLatestSubscriber }
            : {}),
        }),
      failure: (_state, error) => latestSubscriberFailure(observation, error),
      signal,
      expectedReadStatus: 200,
      capturedCurrent: () =>
        current() &&
        (!required ||
          required.some((scope) =>
            owner.authorization.session?.scopes.includes(scope),
          )),
    });
  }
  private twitchUserInfo(
    operation: PlatformOperation<
      "twitch",
      "broadcaster-info-get" | "user-info-get"
    >,
    signal?: AbortSignal,
  ): Promise<AutomationPlatformResult> {
    const intent = { ...operation };
    const observation = userInfoObservation();
    const owner = this.owner("twitch");
    const identity = owner.authorization.session;
    const incarnation = owner.connectionIdentity;
    let required: readonly string[] | undefined;
    const current = () =>
      owner.authorization.session?.accountId === identity?.accountId &&
      owner.authorization.session?.clientId === identity?.clientId &&
      owner.lifecycle === "open" &&
      owner.connectionIdentity === incarnation;
    return this.withAccountOperation({
      provider: "twitch",
      effect: platformActionCatalog[operation.type].policy.effect,
      execute: (account, request, check) =>
        executeTwitchUserInfo(account, intent, request, check, observation, {
          current,
          scopes: () => owner.authorization.session?.scopes ?? [],
          select: (scopes) => {
            required = scopes;
          },
          ...(this.options.twitchUsers?.activityHistory
            ? {
                history: (
                  accountId: string,
                  userId: string,
                  fence: () => boolean,
                ) =>
                  this.options.twitchUsers!.activityHistory!(
                    accountId,
                    userId,
                    fence,
                  ).then((history) => ({
                    status: "available" as const,
                    ...history,
                  })),
              }
            : {}),
        }),
      failure: (_state, error) => userInfoFailure(observation, error),
      signal,
      expectedReadStatus: 200,
      capturedCurrent: () =>
        current() &&
        (!required ||
          required.some((scope) =>
            owner.authorization.session?.scopes.includes(scope),
          )),
    });
  }
  private clipDownloads(
    operation: PlatformOperation<"twitch", "clip-download-urls-get">,
    signal?: AbortSignal,
  ): Promise<AutomationPlatformResult> {
    return this.withAccountOperation({
      provider: "twitch",
      effect: platformActionCatalog[operation.type].policy.effect,
      execute: (account, request, check) =>
        executeTwitchClipDownloads(account, operation, request, check),
      failure: (_state, error) => clipDownloadFailure(error),
      signal,
      expectedReadStatus: 200,
      requiredScopes: ["channel:manage:clips"],
    });
  }
  private viewerCounter(
    operation: PlatformOperation<
      "twitch",
      "reward-counter-get" | "reward-viewers-list" | "reward-viewer-reset"
    >,
    signal?: AbortSignal,
    prepare?: Prepare,
  ): Promise<AutomationPlatformResult> {
    const selected = structuredClone(operation);
    const owner = this.owner("twitch"),
      session = owner.authorization.session;
    const current = () =>
      !!session &&
      session.accountId === selected.accountId &&
      owner.authorization.session === session &&
      owner.connection.status === "connected";
    if (!current())
      throw new RewardCounterResetError(
        "failure",
        "Connect the selected Twitch broadcaster before using reward counters.",
      );
    const repo = this.counterRepository();
    return this.localMutation(
      async (check, committing) => {
        const guard = () => {
          check();
          if (!current())
            throw new RewardCounterResetError(
              "failure",
              "Twitch account changed during counter access.",
            );
        };
        guard();
        if (selected.type !== "reward-viewer-reset") {
          const result = await repo.readViewer(selected);
          guard();
          return "viewers" in result
            ? { ...result, viewers: [...result.viewers] }
            : result;
        }
        if (!prepare)
          throw new RewardCounterResetError(
            "failure",
            "Run local reward counter resets as an automation.",
          );
        const plan = await repo.prepareViewerReset(selected);
        guard();
        await prepare(structuredClone(plan));
        guard();
        committing();
        return repo.resetViewer(plan, () => {
          guard();
          return true;
        });
      },
      signal,
      RewardCounterResetError,
    );
  }
  private resetRewardCounter(
    operation: PlatformOperation<
      "twitch" | "kick",
      | "reward-counter-reset"
      | "reward-user-counters-reset"
      | "power-up-counter-reset"
      | "power-up-user-counters-reset"
    >,
    signal?: AbortSignal,
    prepare?: Prepare,
  ): Promise<AutomationPlatformResult> {
    const selected = structuredClone(operation);
    const owner = this.owner(selected.provider),
      session = owner.authorization.session;
    if (!session || owner.connection.status !== "connected")
      throw new RewardCounterResetError(
        "failure",
        "Connect the selected account before resetting local reward counters.",
      );
    return this.localMutation(
      (check, committing) =>
        executeRewardCounterReset(
          session.accountId,
          selected,
          this.counterRepository(),
          () => {
            check();
            if (
              owner.authorization.session !== session ||
              owner.connection.status !== "connected"
            )
              throw new RewardCounterResetError(
                "failure",
                "Account changed before the counter reset.",
              );
          },
          committing,
          prepare,
        ),
      signal,
      RewardCounterResetError,
    );
  }
  private configureReward(
    operation: PlatformOperation<"twitch", "reward-configure">,
    signal?: AbortSignal,
    prepare?: Prepare,
  ): Promise<AutomationPlatformResult> {
    const execution = rewardBatchExecution();
    return this.withAccountOperation({
      provider: "twitch",
      effect: platformActionCatalog[operation.type].policy.effect,
      execute: (account, request, check, dispatch, resetDispatch) =>
        executeTwitchRewardConfigure(
          account,
          operation,
          request,
          check,
          dispatch,
          resetDispatch,
          execution,
          prepare,
        ),
      failure: (_state, error) =>
        rewardBatchFailure(execution, error, TwitchRewardConfigureError),
      matches: (url, init) =>
        new URL(url).pathname === "/helix/channel_points/custom_rewards" &&
        init.method === "PATCH",
      signal,
      expectedReadStatus: 200,
      observeDispatch: (state) => observeRewardBatchDispatch(execution, state),
    });
  }
  private rewardGroupControl(
    operation: PlatformOperation<
      "twitch",
      | "reward-group-enabled"
      | "reward-group-paused"
      | "power-up-group-enabled"
      | "power-up-group-paused"
    >,
    signal?: AbortSignal,
    prepare?: Prepare,
  ): Promise<AutomationPlatformResult> {
    const execution = rewardBatchExecution();
    return this.withAccountOperation({
      provider: "twitch",
      effect: platformActionCatalog[operation.type].policy.effect,
      execute: (account, request, check, dispatch, resetDispatch) => {
        const clientId = this.owner("twitch").authorization.session!.clientId;
        const current = () => {
          check();
          if (this.owner("twitch").authorization.session?.clientId !== clientId)
            throw new RequestError("Twitch application changed.");
        };
        return executeRewardGroup(
          account,
          operation,
          request,
          current,
          dispatch,
          resetDispatch,
          clientId,
          this.options.rewardGroups,
          execution,
          prepare,
        );
      },
      failure: (_state, error) =>
        rewardBatchFailure(execution, error, RewardGroupError),
      requiredScopes: [
        rewardResource(operation) === "twitch-power-up"
          ? twitchCustomPowerUpManageScope
          : "channel:manage:redemptions",
      ],
      matches: (url, init) =>
        new URL(url).pathname ===
          (rewardResource(operation) === "twitch-power-up"
            ? powerUpPath
            : "/helix/channel_points/custom_rewards") &&
        init.method === "PATCH",
      signal,
      expectedReadStatus: 200,
      observeDispatch: (state) => observeRewardBatchDispatch(execution, state),
    });
  }
  private rewardTextControl(
    operation: PlatformOperation<"twitch", "reward-title" | "reward-prompt">,
    signal?: AbortSignal,
    prepare?: Prepare,
  ): Promise<AutomationPlatformResult> {
    return this.withAccountOperation({
      provider: "twitch",
      effect: platformActionCatalog[operation.type].policy.effect,
      execute: (account, request, check) => {
        const clientId = this.owner("twitch").authorization.session!.clientId;
        const current = () => {
          check();
          if (this.owner("twitch").authorization.session?.clientId !== clientId)
            throw new Error("Twitch application changed.");
        };
        return executeTwitchRewardText(
          account,
          operation,
          request,
          current,
          clientId,
          this.options.rewardBaselines,
          prepare,
        );
      },
      failure: rewardTextFailure,
      matches: (url, init) =>
        new URL(url).pathname === "/helix/channel_points/custom_rewards" &&
        init.method === "PATCH",
      signal,
      project: (state) => rewardTextFailure(state, undefined),
    });
  }
  youtubeArchive(...args: Parameters<YoutubeControls["archive"]>) {
    return this.youtubeControls.archive(...args);
  }
  private youtubeMetadataControl(
    operation: PlatformOperation<
      "youtube",
      "title" | "category" | "description" | "title-description"
    >,
    signal?: AbortSignal,
  ): Promise<AutomationPlatformResult> {
    return this.youtubeControls.metadata(
      (signal, outcome) =>
        this.withLiveAccount(
          "youtube",

          async (account, request) => {
            const { type, ...fields } = operation;
            const result = await this.live.execute(
              account,
              validateLiveCommand({ ...fields, action: type }),
              request,
            );
            return {
              confirmed: true,
              ...(result.video_id
                ? {
                    video_id: result.video_id,
                    acknowledged: result.acknowledged ?? true,
                    details_available: result.details_available ?? false,
                  }
                : {}),
            };
          },
          { signal, metadataOutcome: outcome },
        ),
      (video_id) => ({
        confirmed: true,
        acknowledged: true,
        details_available: false,
        video_id,
      }),
      signal,
    );
  }
  private async twitchAdControl(
    operation: TwitchAdOperation,
    signal?: AbortSignal,
  ): Promise<AutomationPlatformResult> {
    if (this.adOperations >= 16)
      throw new TwitchAdError(
        "failure",
        "Too many Twitch ad operations are pending. Try again after they finish.",
      );
    this.adOperations++;
    let state: AdDispatchState = { phase: "idle" };
    try {
      if (
        operation.type === "ad-schedule" ||
        operation.type === "preroll-free-time"
      ) {
        const result = await this.readAdSchedule(signal);
        return operation.type === "ad-schedule"
          ? result
          : {
              sampled_at: result.sampled_at,
              preroll_free: result.preroll_free,
              preroll_free_seconds: result.preroll_free_seconds,
            };
      }
      return await this.withLiveAccount(
        operation.provider,
        (account, request) => executeTwitchAd(account, operation, request),
        {
          signal,
          observer: {
            dispatch: () => {
              state = { phase: "dispatched" };
            },
            response: (status) => {
              state = { phase: "response", status };
            },
          },
          retainRefresh: true,
        },
      );
    } catch (error) {
      return adFailure(operation, state, error);
    } finally {
      this.adOperations--;
      if (
        (operation.type === "commercial" || operation.type === "ad-snooze") &&
        state.phase !== "idle"
      )
        this.options.hooks.adScheduleChanged?.();
    }
  }

  audience(query: AudienceQuery, signal: AbortSignal) {
    return this.withLiveAccount(
      query.provider,
      (account, request) => {
        if (query.provider === "youtube")
          return readYoutubePolls(
            account,
            this.owner("youtube").chatId,
            request,
          );
        if (query.provider === "kick")
          return readKickRewards(account, query, request);
        return readAudience(account, { ...query, provider: "twitch" }, request);
      },
      { signal },
    );
  }
  liveCategories(
    provider: AccountProvider,
    query: string,
    region: string,
    signal: AbortSignal,
  ) {
    return this.withLiveAccount(
      provider,
      (account, request) =>
        this.live.categories(account, query, region, request),
      { signal },
    );
  }
  liveSettings(provider: AccountProvider, signal: AbortSignal) {
    return this.withLiveAccount(
      provider,
      (account, request) => this.live.settings(account, request),
      { signal },
    );
  }
  liveStatus(provider: AccountProvider, signal?: AbortSignal) {
    return this.withLiveAccount(
      provider,
      (account, request) => this.live.status(account, request),
      { signal },
    );
  }
  youtubeStudio(signal?: AbortSignal) {
    return this.withLiveAccount(
      "youtube",
      (account, request) => youtubeStudioCatalog(account, request),
      { signal },
    );
  }
  prepareBroadcast(destination: AccountDestination, signal: AbortSignal) {
    return this.withLiveAccount(
      destination.provider,
      (account, request) =>
        prepareAccountBroadcast(destination, account, request),
      { signal },
    );
  }
  private async withLiveAccount<T>(
    provider: AccountCredentialKey,
    operation: (
      account: AccountConnection,
      request: Parameters<LiveAccounts["execute"]>[2],
      check: () => void,
    ) => Promise<T>,
    {
      signal,
      observer,
      metadataOutcome,
      retainRefresh = false,
      confirmReplyResponse = false,
      expectedReadStatus,
      requiredScopes,
      capturedCurrent,
      freshness = { type: "in-flight" },
      accountOnly = false,
    }: AccountAccessOptions = {},
  ): Promise<T> {
    const generation = this.owner(provider).generation;
    const initial = this.owner(provider).connection!;
    if (
      initial.status !== "connected" ||
      !initial.accountId ||
      this.stopping ||
      this.owner(provider).lifecycle === "disconnecting"
    )
      throw new Error("Connect this platform in Connections first.");
    const accountId = initial.accountId;
    const controller = new AbortController();
    const abort = () => controller.abort(new Error("Broadcast setup canceled"));
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
    const operations = accountOnly
      ? this.owner(provider).accountReads
      : this.owner(provider).operations!;
    operations.add(controller);
    const check = () => {
      if (controller.signal.aborted) throw controller.signal.reason;
      if (
        this.stopping ||
        (capturedCurrent !== undefined && !capturedCurrent()) ||
        this.owner(provider).generation !== generation ||
        this.owner(provider).connection?.status !== "connected" ||
        this.owner(provider).authorization.session?.accountId !== accountId
      )
        throw new Error("Account changed. Refresh and try again.");
      if (
        requiredScopes &&
        !("all" in requiredScopes
          ? requiredScopes.all.every((scope) =>
              this.owner(provider).authorization.session?.scopes.includes(
                scope,
              ),
            )
          : requiredScopes.some((scope) =>
              this.owner(provider).authorization.session?.scopes.includes(
                scope,
              ),
            ))
      )
        throw new Error(
          "The required account permission changed. Reconnect and try again.",
        );
    };
    let metadataAcknowledged = false;
    try {
      await (metadataOutcome || retainRefresh
        ? this.refresh(provider)
        : abortable(controller.signal, () => this.refresh(provider)));
      check();
      const account = {
        ...this.owner(provider).connection!,
        scopes: [...this.owner(provider).authorization.session!.scopes],
      };
      const request = async (url: string, init: RequestInit = {}) => {
        check();
        const metadata =
          !accountOnly &&
          provider === "youtube" &&
          init.method === "PUT" &&
          new URL(url).pathname === "/youtube/v3/videos";
        if (metadata && typeof init.body !== "string")
          throw new Error("Invalid YouTube metadata request body.");
        const metadataVideoId =
          metadata && typeof init.body === "string"
            ? (JSON.parse(init.body) as { id: string }).id
            : "";
        let dispatched = false;
        let responseStatus: number | undefined;
        const requestObserver = metadata
          ? {
              dispatch: () => {
                check();
                dispatched = true;
                responseStatus = undefined;
                metadataOutcome?.({
                  phase: "dispatched",
                  videoId: metadataVideoId,
                });
              },
              response: (status: number) => {
                responseStatus = status;
                metadataOutcome?.({
                  phase: "response",
                  videoId: metadataVideoId,
                  status,
                });
                metadataAcknowledged = status >= 200 && status < 300;
              },
            }
          : !observer?.matches || observer.matches(url, init)
            ? observer
            : undefined;
        let readStatus: number | undefined;
        const requiresReadStatus =
          expectedReadStatus !== undefined &&
          (init.method === undefined || init.method === "GET");
        try {
          const result = await this.authenticated(
            provider,
            url,
            init,
            controller.signal,
            requestObserver ||
              requiresReadStatus ||
              requiredScopes ||
              capturedCurrent
              ? {
                  authorize:
                    requestObserver === observer
                      ? observer?.authorize
                      : undefined,
                  dispatch: () => {
                    check();
                    requestObserver?.dispatch();
                  },
                  response: (status) => {
                    if (requiresReadStatus) readStatus = status;
                    requestObserver?.response(status);
                  },
                }
              : undefined,
            !!metadataOutcome || retainRefresh,
            requestObserver === observer
              ? observer?.retryUnauthorized
              : undefined,
            freshness,
          );
          if (requiresReadStatus && readStatus !== expectedReadStatus)
            throw new RequestError(
              "The platform returned an unexpected read response.",
            );
          if (requestObserver === observer) observer?.body?.(result);
          const replyResponse =
            confirmReplyResponse &&
            credentialProvider(provider) === "kick" &&
            init.method === "POST" &&
            new URL(url).origin === "https://api.kick.com" &&
            new URL(url).pathname === "/public/v1/chat";
          if (!metadata && !replyResponse) check();
          return result;
        } catch (error) {
          if (metadata)
            return youtubeMetadataFailure(responseStatus, dispatched, error);
          throw error;
        }
      };
      const result = await operation(account, request, check);
      // Reads/ordinary commands retain their lifetime fence. A confirmed metadata
      // acknowledgement remains true even if the account changes immediately after it.
      if (!metadataAcknowledged) check();
      return result;
    } catch (e) {
      if (e instanceof ProviderError) {
        if (
          !accountOnly &&
          provider === "youtube" &&
          ["liveChatEnded", "liveChatNotFound", "videoNotFound"].includes(
            e.reason,
          )
        ) {
          this.owner(provider).videoId = undefined;
          this.owner(provider).chatId = undefined;
          check();
          if (!this.youtubeRefresh) await this.refreshYoutube(true);
        }
        if (e.reason === "quotaExceeded") throw e;
        if (accountOnly) throw e;
        if (e.status === 429)
          throw new Error(
            "Platform rate limit reached. Wait a moment before trying again.",
          );
        if (e.status >= 500)
          throw new Error(
            "The platform could not confirm this action. Check your channel before trying again.",
          );
      }
      throw e;
    } finally {
      signal?.removeEventListener("abort", abort);
      operations.delete(controller);
    }
  }
  private schedule(provider: AccountCredentialKey) {
    if (this.stopping) return;
    const session = this.owner(provider).authorization.session;
    if (!session) return;
    // One scoped timer fiber per provider; a newer schedule replaces the old one.
    Queue.offerUnsafe(
      this.wakeups.get(provider)!,
      Math.max(
        1000,
        Math.min(
          this.owner(provider).connection?.error ? 30000 : 3600000,
          provider === "twitch" ? this.pyramidReadDueAt - Date.now() : Infinity,
          provider === "youtube"
            ? this.youtubeSubscriberObserver.dueAt() - Date.now()
            : Infinity,
          provider === "youtube" &&
            this.options.hooks.youtubeBroadcasts &&
            this.options.runEvents !== false &&
            !this.youtubeBroadcastMonitor.pending
            ? this.youtubeBroadcastMonitor.dueAt - Date.now()
            : Infinity,
          session.expiresAt - Date.now() - 120000,
        ),
      ),
    );
  }
  async refresh(
    provider: AccountCredentialKey,
    force = false,
  ): Promise<AccountSession> {
    let changedYoutubeGrants = false;
    const previous = this.owner(provider).refreshing;
    if (previous) return previous;
    const work = this.exclusive(provider, async () => {
      let session = this.owner(provider).authorization.session;
      if (!session) throw new Error("Connect your account first");
      try {
        if (force || session.expiresAt < Date.now() + 120000) {
          const fresh = await this.api.refresh(session, this.lifetime.signal);
          // Refresh tokens can rotate. Save the new pair before any consumer uses it.
          await this.vault.write(provider, fresh);
          changedYoutubeGrants =
            provider === "youtube" &&
            (session.accountId !== fresh.accountId ||
              JSON.stringify([...session.scopes].sort()) !==
                JSON.stringify([...fresh.scopes].sort()));
          if (changedYoutubeGrants) void this.youtubeIntake.stop();
          this.owner(provider).authorization = {
            type: "authenticated",
            session: fresh,
          };
          session = fresh;
          if (changedYoutubeGrants)
            await this.youtubeBroadcastMonitor.retire("grant-changed");
          this.update(provider, { scopes: fresh.scopes });
          if (provider === "twitch-bot") this.bot.permissionsChanged();
          this.owner(provider).validatedAt = undefined;
          const identity = await this.api.identity(
            credentialProvider(provider),
            fresh.accessToken,
            fresh.clientId,
            this.lifetime.signal,
            credentialRole(provider),
          );
          if (identity.accountId !== session.accountId)
            throw new ProviderError(401, "identity-changed");
          if (credentialRole(provider) !== "bot") await this.configure(session);
          this.owner(provider).validatedAt = Date.now();
        } else if (
          !(this.owner(provider).validatedAt !== undefined) ||
          (provider === "twitch" &&
            Date.now() - (this.owner(provider).validatedAt ?? 0) >= 3600000)
        ) {
          const identity = await this.api.identity(
            credentialProvider(provider),
            session.accessToken,
            session.clientId,
            this.lifetime.signal,
            credentialRole(provider),
          );
          if (identity.accountId !== session.accountId)
            throw new ProviderError(401, "identity-changed");
          this.owner(provider).validatedAt = Date.now();
        }
        this.update(provider, { error: null, scopes: session.scopes });
        return session;
      } catch (error) {
        if (!authorizationRejected(error)) {
          // Network, storage and capability failures do not revoke account identity.
          this.update(provider, {
            error:
              error instanceof ProviderError
                ? error.message
                : credentialMessage(
                    error,
                    "Account refresh could not complete.",
                    "Check the connection and credential storage, then retry.",
                  ),
          });
        } else {
          if (provider === "youtube") {
            void this.youtubeIntake.stop();
            await this.youtubeBroadcastMonitor.retire("grant-changed");
          }
          this.update(provider, {
            status: "auth-required",
            error:
              error instanceof ProviderError &&
              error.reason === "kick-bot-relay-outdated"
                ? signInMessage(error)
                : credentialRole(provider) === "bot"
                  ? "Account access needs attention. Reconnect to continue sending messages."
                  : "Account access needs attention. Reconnect to continue receiving alerts.",
            events: "offline",
          });
          if (provider === "twitch-bot") this.bot.abort();
          this.owner(provider).worker?.stop?.();
          this.owner(provider).worker?.controller.abort();
          if (credentialRole(provider) !== "bot")
            await this.configure(session, false);
        }
        throw error;
      }
    });
    const owner = this.owner(provider);
    owner.refreshing = work;
    try {
      await work;
    } finally {
      owner.refreshing = undefined;
    }
    // A stream can itself request fresh credentials. Never join that stream
    // from its own refresh, or under the credential serialization lock.
    if (
      changedYoutubeGrants &&
      !this.stopping &&
      this.options.runEvents !== false &&
      owner.lifecycle === "open" &&
      owner.connection.status === "connected"
    ) {
      void this.refreshYoutube(true).catch(() => {
        if (
          !this.stopping &&
          owner.lifecycle === "open" &&
          owner.connection.status === "connected" &&
          !this.youtubeIntake.listening
        )
          this.update("youtube", {
            events: "degraded",
            eventError:
              "YouTube permissions changed. Refresh YouTube to reconnect.",
          });
      });
    }
    return work;
  }
  async disconnect(
    provider: AccountCredentialKey,
    role: "broadcaster" | "bot" = "broadcaster",
    expectedAccountId?: string,
    signal?: AbortSignal,
  ) {
    signal?.throwIfAborted();
    if (
      role === "bot" &&
      (provider === "twitch" || provider === "kick" || provider === "youtube")
    )
      provider = `${provider}-bot`;
    const owner = this.owner(provider);
    // Internal cleanup can cancel a pending sign-in before it has an ID.
    // A reviewed disconnect must match the saved role before any cancellation.
    const checkIdentity = () => {
      if (
        expectedAccountId !== undefined &&
        (owner.authorization.session?.accountId !== expectedAccountId ||
          owner.connection.accountId !== expectedAccountId ||
          owner.connection.status === "authorizing")
      )
        throw new RequestError(
          "Account changed. Review the account before disconnecting.",
          409,
        );
    };
    checkIdentity();
    this.cancelConnectionProfile(provider);
    this.abortLive(provider);
    // Abort first so a late OAuth completion or event cannot resurrect this account.
    this.owner(provider).generation =
      (this.owner(provider).generation ?? 0) + 1;
    this.owner(provider).lifecycle = "disconnecting";
    this.cancel(provider);
    if (provider === "twitch-bot") this.bot.abort();
    this.owner(provider).worker?.stop?.();
    this.owner(provider).worker?.controller.abort();
    try {
      await this.stopWorker(provider);
    } catch (error) {
      this.owner(provider).lifecycle = this.stopping ? "closed" : "open";
      throw error;
    }
    return this.exclusive(provider, async () => {
      checkIdentity();
      this.cancel(provider);
      const session = this.owner(provider).authorization.session;
      if (provider === "youtube")
        await this.youtubeBroadcastMonitor.retire("account-disconnected");
      Queue.offerUnsafe(this.wakeups.get(provider)!, null);
      await this.stopWorker(provider);
      // A locked store must never be reported as a successful deletion.
      try {
        await this.vault.remove(provider);
      } catch (error) {
        if (session)
          if (credentialRole(provider) !== "bot")
            await this.configure(session, false);
        const message = credentialMessage(
          error,
          "Could not remove the saved session from system credential storage.",
          "Retry Disconnect and approve any system access prompt.",
        );
        this.update(provider, {
          status: "error",
          events: "offline",
          error: message,
        });
        throw new Error(message);
      }
      let sourceError = false;
      if (session) {
        try {
          if (credentialRole(provider) !== "bot")
            await this.configure(session, false);
        } catch {
          sourceError = true;
        }
      }
      this.owner(provider).authorization = { type: "anonymous" };
      if (credentialRole(provider) !== "bot")
        this.options.hooks.resetChat?.(credentialProvider(provider));
      this.owner(provider).videoId = undefined;
      if (provider === "kick") this.options.hooks.relayAccount(null);
      this.update(provider, {
        status: "disconnected",
        accountId: null,
        displayName: null,
        connectedAt: null,
        scopes: [],
        error: sourceError
          ? "Session removed, but source settings could not be saved. Check local storage."
          : null,
        events: "offline",
        eventError: null,
        ...(provider === "twitch" ? { chatSourceError: null } : {}),
        ...(provider === "twitch-bot"
          ? { whisperEvents: { status: "offline" as const, error: null } }
          : {}),
      });
      if (session) {
        try {
          await this.api.revoke(
            session,
            credentialRole(provider),
            signal
              ? AbortSignal.any([this.lifetime.signal, signal])
              : this.lifetime.signal,
          );
        } catch {
          this.update(provider, {
            error:
              "Session removed from this device. Platform revocation failed; remove stream3 from your account's authorized apps if needed.",
          });
        }
      }
    }).finally(
      () =>
        (this.owner(provider).lifecycle = this.stopping ? "closed" : "open"),
    );
  }
  private async stopWorker(provider: AccountCredentialKey) {
    this.reads.invalidate(providerDataOrigins[credentialProvider(provider)]);
    if (provider === "twitch") {
      try {
        await this.stopWorker("twitch-bot");
      } catch {
        /* Closing the owning socket also retires an uncertain contribution. */
      }
    }
    this.owner(provider).chatBindingRevision++;
    if (provider === "twitch" || provider === "kick")
      this.update(provider, { emoteEvents: undefined });
    if (provider === "twitch-bot") return this.bot.stop();
    if (provider === "youtube") return this.youtubeIntake.stop();
    const worker = this.owner(provider).worker;
    if (worker) {
      worker.stop?.();
      worker.controller.abort();
      await worker.task;
      this.owner(provider).worker = undefined;
    }
    if (provider === "twitch") this.bot.transportClosed();
  }
  relayStatus(connected: boolean) {
    if (connected && !this.relayOnline) this.kickReconcile?.abort();
    this.relayOnline = connected;
    if (
      this.owner("kick").authorization.type === "authenticated" &&
      this.owner("kick").worker !== undefined
    )
      this.update(
        "kick",
        connected || this.kickHealth.events !== "listening"
          ? this.kickHealth
          : {
              events: "degraded",
              eventError:
                "Account relay is offline. Alerts will resume when it reconnects.",
            },
      );
  }
  firstWordsConnected(provider: AccountProvider, accountId: string) {
    const owner = this.owner(provider);
    return (
      !this.stopping &&
      owner.lifecycle === "open" &&
      ["connected", "authorizing"].includes(owner.connection.status) &&
      owner.authorization.type === "authenticated" &&
      owner.authorization.session.accountId === accountId
    );
  }
  captureFirstWords(provider: AccountProvider) {
    const owner = this.owner(provider);
    const accountId = owner.authorization.session?.accountId;
    if (!accountId || !this.firstWordsConnected(provider, accountId))
      throw new Error(`Connect ${provider} before resetting First Words.`);
    const bindingRevision = owner.chatBindingRevision;
    const scopes = JSON.stringify(
      [...owner.authorization.session!.scopes].sort(),
    );
    return {
      accountId,
      isCurrent: () => {
        const current = this.owner(provider);
        return (
          this.firstWordsConnected(provider, accountId) &&
          current.chatBindingRevision === bindingRevision &&
          JSON.stringify(
            [...(current.authorization.session?.scopes ?? [])].sort(),
          ) === scopes
        );
      },
    };
  }
  kickEventGuard(accountId: string) {
    const generation = this.owner("kick").generation;
    return () => {
      const owner = this.owner("kick");
      return (
        !this.stopping &&
        owner.generation === generation &&
        owner.authorization.session?.accountId === accountId &&
        owner.authorization.session.scopes.includes("events:subscribe") &&
        ["connected", "authorizing"].includes(owner.connection.status)
      );
    };
  }
  async relayEvent(event: PlatformEvent) {
    const session = this.owner("kick").authorization.session;
    const state = this.owner("kick").connection!;
    const payload = decodeProvider(
      Schema.Struct({
        broadcaster: Schema.optional(
          Schema.Struct({
            user_id: Schema.Union([Schema.String, Schema.Number]),
          }),
        ),
      }),
      event.payload,
    );
    if (
      !session ||
      !["connected", "authorizing"].includes(state.status) ||
      String(payload?.broadcaster?.user_id) !== session.accountId ||
      !kickEvents.includes(event.type) ||
      event.sourceId !== "kick"
    )
      return false;
    if (event.type === "chat.message.sent") {
      const captured = this.captureFirstWords("kick");
      const isCurrent = () =>
        captured.isCurrent() &&
        this.owner("kick").authorization.session?.scopes.includes(
          "events:subscribe",
        ) === true;
      if (!isCurrent()) return false;
      await this.options.hooks.event(event, {
        kind: "chat",
        authority: {
          provider: "kick",
          accountId: session.accountId,
          channelId: session.accountId,
          isCurrent,
        },
      });
    } else await this.options.hooks.event(event);
    return true;
  }
  private closing?: Promise<void>;
  close(): Promise<void> {
    return (this.closing ??= this.closeOwned());
  }
  private async closeOwned() {
    this.ownedReads.close();
    this.kickControls.closeContext();
    this.stopping = true;
    this.subscriberDemandStop?.();
    this.subscriberDemandStop = undefined;
    this.wakeRestorations();
    this.lifetime.abort();
    for (const provider of ownerKeys) this.abortLive(provider);
    for (const provider of ownerKeys) {
      this.cancel(provider);
      Queue.offerUnsafe(this.wakeups.get(provider)!, null);
      if (provider === "twitch-bot") this.bot.abort();
      this.owner(provider).worker?.stop?.();
      this.owner(provider).worker?.controller.abort();
    }
    await this.moderationWork?.catch(() => {});
    await this.kickTransitions;
    await this.kickControls.drain();
    await this.youtubeRefresh?.catch(() => {});
    await this.youtubeBroadcastMonitor.drain();
    await this.youtubeSubscriberObserver.close();
    let broadcastRetirementError: unknown;
    try {
      await this.youtubeBroadcastMonitor.retire("shutdown");
    } catch (error) {
      broadcastRetirementError = error;
    }
    await Promise.allSettled(
      ownerKeys.map((provider) => this.stopWorker(provider)),
    );
    await Promise.allSettled(
      ownerKeys.map((provider) => this.owner(provider).tail),
    );
    await this.sevenTV.close();
    for (const owner of this.owners.values()) {
      owner.authorization = { type: "anonymous" };
      owner.lifecycle = "closed";
    }
    if (broadcastRetirementError) throw broadcastRetirementError;
  }
}
