import {
  TwitchPowerUpPageSchema,
  TwitchPowerUpCreatedSchema,
  powerUpExample,
  powerUpPageCapacity,
} from "../twitch/twitch-custom-power-ups";
import {
  TwitchRosterPageSchema,
  RewardInventoryPageSchema,
  YoutubeBroadcastPageSchema,
  inventoryExamples,
} from "./account-inventory";
import { providerUserTarget } from "./account-target";
import {
  TwitchLibraryResult,
  twitchLibraryExamples,
} from "../twitch/twitch-library";
import {
  TwitchClipsResultSchema,
  twitchClipsExample,
} from "../twitch/twitch-clips-list";
import {
  TwitchStreamsResultSchema,
  twitchStreamsExample,
} from "../twitch/twitch-followed-streams";
import type { AutomationPlatformGroup } from "./automation-placement";
import {
  youtubeChatResultCapacity,
  type YoutubeChatStep,
  youtubePollResultCapacity,
  YoutubePollResultSchema,
} from "../youtube/youtube-chat";

import { AutomationRuntimeFieldsSchema } from "./automation-value";
import { TwitchRewardManagementResultSchema } from "../twitch/twitch-reward-management";
import type { PlatformPreparationPlan } from "../twitch/twitch-moderation-command";
import type { PreparedPlatformOperation } from "./automation-platform-policy";
import type { TwitchChatStep } from "../twitch/twitch-chat";
import type { KickChat } from "../kick/kick-chat";
import {
  twitchChatSendResultCapacity,
  twitchChatResultCapacity,
  twitchChatExample,
  TwitchPinnedChatResultSchema,
  TwitchChatAnnouncementResultSchema,
} from "../twitch/twitch-chat";
import { kickChatResultCapacity } from "../kick/kick-chat";
import {
  normalizeTwitchUserSelection,
  TwitchPresentUserResultSchema,
  TwitchRandomUsersResultSchema,
  twitchPresentUserCapacity,
  twitchPresentUserExample,
  twitchRandomUsersCapacity,
  twitchRandomUsersExample,
} from "../twitch/twitch-users";
import {
  TwitchGuestStarSettingsResultSchema,
  TwitchGuestStarSessionResultSchema,
  TwitchGuestStarInvitesResultSchema,
  TwitchGuestStarSlotAssignResultSchema,
  twitchGuestStarActionExample,
  twitchGuestStarResultCapacity,
  normalizeTwitchGuestStarOperation,
  TwitchGuestStarSessionCreateResultSchema,
  TwitchGuestStarSessionEndResultSchema,
  TwitchGuestStarInviteSendResultSchema,
  TwitchGuestStarInviteDeleteResultSchema,
  TwitchGuestStarSlotDeleteResultSchema,
  TwitchGuestStarSlotUpdateResultSchema,
  TwitchGuestStarSlotSettingsUpdateResultSchema,
  TwitchGuestStarSettingsUpdateResultSchema,
} from "../twitch/twitch-guest-star";
import {
  YoutubeBroadcasterInfoResultSchema,
  youtubeBroadcasterInfoResultCapacity,
  youtubeBroadcasterInfoExample,
} from "../youtube/youtube-user-info";
import {
  KickRandomUsersResultSchema,
  kickRandomUsersCapacity,
  kickRandomUsersExample,
  resolveKickUserCount,
} from "../kick/kick-users";
import {
  KickBroadcasterInfoResultSchema,
  KickUserInfoResultSchema,
  kickBroadcasterInfoResultCapacity,
  kickUserInfoResultCapacity,
  kickBroadcasterInfoExample,
  kickUserInfoExample,
} from "../kick/kick-user-info";
import { kickBanCapacity, kickBanPreview } from "../kick/kick-ban";
import {
  resolveTwitchRewardCost,
  resolveTwitchRewardCooldown,
  resolveTwitchRewardColor,
  resolveTwitchRewardRedeems,
  userGroup,
  resolveTwitchPinDuration,
  login,
  validateWarning,
  validatePoll,
  resolveTwitchPredictionWinner,
} from "./automation-platform-normalizers";
import {
  youtubeModerationBroadcastLimit,
  youtubeModerationIdentityByteLimit,
  YoutubeModerationBroadcastResultSchema,
} from "../youtube/youtube-moderation";
import { youtubeMetadataResultCapacity } from "../youtube/youtube-metadata";
import {
  kickTitleExample,
  kickCategoryExample,
  kickCategoryResultCapacity,
  KickCategoryResultSchema,
} from "../kick/kick-channel";

import {
  isTwitchRewardUpdateOperation,
  twitchRewardUpdateResultCapacity,
  twitchRewardUpdateExample,
  TwitchRewardUpdateResultSchema,
} from "../twitch/twitch-reward-update";
import {
  isTwitchPredictionEndOperation,
  twitchPredictionEndOperationStatus,
  twitchPredictionEndResultCapacity,
  twitchPredictionEndExample,
  TwitchPredictionEndResultSchema,
} from "../twitch/twitch-prediction-end";
import {
  twitchBroadcasterInfoResultCapacity,
  twitchUserInfoResultCapacity,
  twitchBroadcasterInfoExample,
  twitchUserInfoExample,
  TwitchBroadcasterInfoResultSchema,
  TwitchUserInfoResultSchema,
} from "../twitch/twitch-user-info";

import {
  twitchRewardTextResultCapacity,
  twitchRewardTextExample,
} from "../twitch/twitch-reward-text";

import {
  twitchRewardRedemptionResultCapacity,
  twitchRewardRedemptionExample,
  TwitchRewardRedemptionResultSchema,
} from "../twitch/twitch-reward-redemption";

import {
  twitchRewardCooldownResultCapacity,
  twitchRewardCooldownExample,
} from "../twitch/twitch-reward-cooldown";

import {
  twitchRewardCostResultCapacity,
  twitchRewardCostExample,
} from "../twitch/twitch-reward-cost";

import {
  twitchRewardColorResultCapacity,
  twitchRewardColorExample,
} from "../twitch/twitch-reward-color";

import {
  twitchRewardLimitResultCapacity,
  twitchRewardLimitExample,
} from "../twitch/twitch-reward-limits";

import {
  rewardCounterExample,
  rewardViewerExample,
  RewardCounterReadSchema,
  RewardViewerPageSchema,
  RewardViewerResetResultSchema,
} from "../twitch/reward-counters";
import {
  rewardCounterResetResultCapacity,
  rewardCounterResetExample,
  RewardCounterResetResultSchema,
} from "../twitch/reward-counter-reset";

import {
  twitchRewardConfigureResultCapacity,
  twitchRewardConfigureExample,
  TwitchRewardConfigureResultSchema,
} from "../twitch/twitch-reward-configure";

import {
  rewardGroupResultCapacity,
  rewardGroupExample,
  RewardGroupResultSchema,
} from "../twitch/reward-groups";

import {
  twitchRewardStateResultCapacity,
  twitchRewardStateExample,
} from "../twitch/twitch-reward-state";

import {
  twitchRewardInfoResultCapacity,
  twitchRewardInfoExample,
  TwitchRewardInfoResultSchema,
} from "../twitch/twitch-reward-info";

import {
  twitchRaidResultCapacity,
  twitchRaidExample,
  TwitchRaidStartResultSchema,
  TwitchRaidCancelResultSchema,
} from "../twitch/twitch-raids";

import {
  twitchPredictionResolveResultCapacity,
  isTwitchPredictionResolveOperation,
  twitchPredictionResolveInitialCapacity,
  twitchPredictionResolveExample,
  TwitchPredictionResolveLatestResultSchema,
  TwitchPredictionResolveIdResultSchema,
} from "../twitch/twitch-prediction-resolve";

import {
  twitchShieldModeCapacity,
  twitchShieldModeExample,
  TwitchShieldModeResultSchema,
} from "../twitch/twitch-shield-mode";
import {
  twitchActivePollResultCapacity,
  twitchActivePollExample,
  TwitchActivePollResultSchema,
} from "../twitch/twitch-active-poll";
import {
  twitchActiveCharityResultCapacity,
  twitchActiveCharityExample,
  TwitchActiveCharityResultSchema,
} from "../twitch/twitch-active-charity";
import {
  twitchViewerCountResultCapacity,
  twitchViewerCountExample,
  TwitchViewerCountResultSchema,
} from "../twitch/twitch-viewer-count";
import {
  twitchFollowerCountResultCapacity,
  twitchFollowerCountExample,
  TwitchFollowerCountResultSchema,
} from "../twitch/twitch-follower-count";
import {
  twitchClipCreateResultCapacity,
  twitchClipDownloadResultCapacity,
  twitchClipCreateExample,
  twitchClipDownloadExample,
  TwitchClipDownloadResultSchema,
  TwitchClipCreateResultSchema,
} from "../twitch/twitch-clips";

import {
  twitchLatestFollowerResultCapacity,
  twitchLatestFollowerExample,
  TwitchLatestFollowerResultSchema,
} from "../twitch/twitch-latest-follower";
import {
  twitchLatestSubscriberResultCapacity,
  twitchLatestSubscriberExample,
  TwitchLatestSubscriberResultSchema,
} from "../twitch/twitch-latest-subscriber";
import {
  normalizeTwitchSubCounterSet,
  TwitchSubCounterGetResultSchema,
  TwitchSubCounterSetResultSchema,
  twitchSubCounterGetResultCapacity,
  twitchSubCounterSetResultCapacity,
  twitchSubCounterGetExample,
  twitchSubCounterSetExample,
} from "../twitch/twitch-sub-counter";
import {
  twitchSubscriberCountResultCapacity,
  twitchSubscriberCountExample,
  TwitchSubscriberCountResultSchema,
} from "../twitch/twitch-subscriber-count";
import {
  twitchClearChatResultCapacity,
  twitchClearChatExample,
  TwitchClearChatResultSchema,
} from "../twitch/twitch-clear-chat";

import {
  twitchTagsResultCapacity,
  twitchTagsExample,
  TwitchTagsResultSchema,
} from "../twitch/twitch-tags";

import {
  twitchStreamMarkerResultCapacity,
  twitchStreamMarkerExample,
  TwitchStreamMarkerResultSchema,
} from "../twitch/twitch-stream-marker";

import {
  twitchCategoryResultCapacity,
  twitchCategoryExample,
  TwitchCategoryLookupResultSchema,
  twitchCategoryLookupExample,
  twitchCategoryLookupCapacity,
} from "../twitch/twitch-category";

import {
  twitchTitleResultCapacity,
  twitchTitleExample,
} from "../twitch/twitch-title";

import {
  twitchBrandedContentResultCapacity,
  twitchBrandedContentExample,
  TwitchBrandedContentResultSchema,
} from "../twitch/twitch-branded-content";

import {
  twitchFollowAgeResultCapacity,
  twitchFollowAgeExample,
  TwitchFollowAgeResultSchema,
} from "../twitch/twitch-follow-age";
import {
  twitchTeamInfoResultCapacity,
  twitchTeamInfoExample,
  TwitchTeamInfoResultSchema,
} from "../twitch/twitch-team-info";

import {
  UserGroupAddResultSchema,
  UserGroupRemoveResultSchema,
  UserGroupContainsResultSchema,
  userGroupExample,
  userGroupResultCapacity,
} from "./user-groups";

import {
  twitchActivePredictionResultCapacity,
  twitchActivePredictionExample,
  TwitchActivePredictionResultSchema,
} from "../twitch/twitch-active-prediction";

import {
  twitchPollCreateExample,
  twitchPollCreateResultCapacity,
  TwitchPollCreateResultSchema,
} from "../twitch/twitch-poll-create";
import {
  twitchPollEndExample,
  twitchPollEndResultCapacity,
  TwitchPollEndResultSchema,
} from "../twitch/twitch-poll-end";

import {
  twitchPredictionCreateResultCapacity,
  twitchPredictionCreateExample,
  TwitchPredictionCreateResultSchema,
} from "../twitch/twitch-prediction-create";

import {
  twitchWarnResultCapacity,
  twitchWarnExample,
  twitchBanResultCapacity,
  twitchBanExample,
} from "../twitch/twitch-moderation-command";

import type { AutomationRuntimeFields } from "./automation-value";

import { audienceInteractions } from "./audience";
import {
  AutomationPlatformOperationSchemas,
  type AutomationPlatformOperation,
  type platformOperationProviders,
} from "./automation-platform";
import { bindCatalog } from "./automation-catalog-core";
import * as Schema from "effect/Schema";

const acknowledged = Schema.Struct({ acknowledged: Schema.Boolean });
// Escaped JSON identities can use two bytes per allowed UTF-8 byte.
const youtubeIdentityCapacity = "\\".repeat(youtubeModerationIdentityByteLimit);
const metadataResult = Schema.Struct({
  confirmed: Schema.Boolean,
  acknowledged: Schema.Boolean,
  details_available: Schema.Boolean,
  video_id: Schema.optional(Schema.String),
});
const rewardResult = Schema.Struct({
  reward_id: Schema.String,
  title: Schema.String,
  cost: Schema.Number,
  enabled: Schema.Boolean,
});
const adSchedule = Schema.Struct({
  sampled_at: Schema.String,
  preroll_free: Schema.Boolean,
  preroll_free_seconds: Schema.Number,
  snooze_count: Schema.Number,
  snooze_refresh_at: Schema.NullOr(Schema.String),
  next_ad_at: Schema.NullOr(Schema.String),
  last_ad_at: Schema.NullOr(Schema.String),
  duration_seconds: Schema.Number,
});

export type PlatformExecutionMode = "direct" | "owned" | "prepared";
export type PlatformProvider<K extends AutomationPlatformOperation["type"]> =
  (typeof platformOperationProviders)[K][number];

const powerUpMutation = {
  group: "rewards",
  execution: { twitch: "prepared" },
  policy: { effect: "write", retry: "never" },
} as const;
const powerUpState = {
  ...powerUpMutation,
  output: acknowledged,
  capacity: () => ({ acknowledged: false }),
  preview: () => ({ acknowledged: true }),
};
const powerUpGroup = {
  ...powerUpMutation,
  output: RewardGroupResultSchema,
  capacity: () => rewardGroupResultCapacity,
  preview: () => rewardGroupExample,
};
const powerUpReset = {
  ...powerUpMutation,
  output: RewardCounterResetResultSchema,
  capacity: () => rewardCounterResetResultCapacity,
  preview: () => rewardCounterResetExample,
};
const definitions = {
  "power-up-list": {
    group: "rewards",
    execution: { twitch: "owned" },
    policy: { effect: "read", retry: "safe" },
    output: TwitchPowerUpPageSchema,
    capacity: () => powerUpPageCapacity,
    preview: () => ({ powerUps: [powerUpExample], nextOffset: null }),
    label: "Get custom power-up info",
    create: () => ({
      provider: "twitch",
      accountId: "",
      type: "power-up-list",
    }),
  },
  "power-up-create": {
    ...powerUpMutation,
    label: "Create custom power-up",
    output: TwitchPowerUpCreatedSchema,
    capacity: () => ({ acknowledged: true, powerUpId: "\0".repeat(512) }),
    preview: () => ({
      acknowledged: true,
      powerUpId: powerUpExample.powerUpId,
    }),
    create: () => ({
      provider: "twitch",
      accountId: "",
      type: "power-up-create",
      title: "",
      bits: 100,
      enabled: false,
    }),
  },
  "power-up-update": {
    ...powerUpState,
    label: "Update custom power-up",
    create: () => ({
      provider: "twitch",
      accountId: "",
      type: "power-up-update",
      powerUpId: "",
      changes: {},
    }),
  },
  "power-up-enabled": {
    ...powerUpState,
    label: "Set custom power-up enabled state",
    create: () => ({
      provider: "twitch",
      accountId: "",
      type: "power-up-enabled",
      powerUpId: "",
      state: "enabled",
    }),
  },
  "power-up-paused": {
    ...powerUpState,
    label: "Set custom power-up paused state",
    create: () => ({
      provider: "twitch",
      accountId: "",
      type: "power-up-paused",
      powerUpId: "",
      state: "paused",
    }),
  },
  "power-up-group-enabled": {
    ...powerUpGroup,
    label: "Set custom power-up group enabled state",
    create: () => ({
      provider: "twitch",
      accountId: "",
      type: "power-up-group-enabled",
      group: { type: "id", id: "" },
      state: "enabled",
    }),
  },
  "power-up-group-paused": {
    ...powerUpGroup,
    label: "Set custom power-up group paused state",
    create: () => ({
      provider: "twitch",
      accountId: "",
      type: "power-up-group-paused",
      group: { type: "id", id: "" },
      state: "paused",
    }),
  },
  "power-up-counter-reset": {
    ...powerUpReset,
    label: "Reset custom power-up counter",
    create: () => ({
      provider: "twitch",
      accountId: "",
      type: "power-up-counter-reset",
      powerUpId: "",
    }),
  },
  "power-up-user-counters-reset": {
    ...powerUpReset,
    label: "Reset custom power-up user counters",
    create: () => ({
      provider: "twitch",
      accountId: "",
      type: "power-up-user-counters-reset",
      powerUpId: "",
    }),
  },
  "reward-counter-get": {
    group: "rewards",
    label: "Read Twitch reward counter",
    capacity: () => ({ ...rewardCounterExample, ...rewardViewerExample }),
    preview: (op) => ({
      ...rewardCounterExample,
      ...(op.userId !== undefined ? rewardViewerExample : {}),
    }),
    execution: { twitch: "owned" },
    output: RewardCounterReadSchema,
    policy: { effect: "read", retry: "safe" },
    create: () => ({
      type: "reward-counter-get",
      provider: "twitch",
      accountId: "",
      rewardId: "",
    }),
  },
  "reward-viewers-list": {
    group: "rewards",
    label: "List Twitch reward viewer counts",
    capacity: () => ({
      ...rewardCounterExample,
      viewers: [rewardViewerExample],
      nextCursor: null,
    }),
    preview: () => ({
      ...rewardCounterExample,
      viewers: [rewardViewerExample],
      nextCursor: null,
    }),
    execution: { twitch: "owned" },
    output: RewardViewerPageSchema,
    policy: { effect: "read", retry: "safe" },
    create: () => ({
      type: "reward-viewers-list",
      provider: "twitch",
      accountId: "",
      rewardId: "",
    }),
  },
  "reward-viewer-reset": {
    group: "rewards",
    label: "Reset one Twitch viewer’s reward count",
    capacity: () => ({ reset: false, userId: "9".repeat(100), cleared: 256 }),
    preview: () => ({ reset: true, userId: "456", cleared: 1 }),
    execution: { twitch: "prepared" },
    output: RewardViewerResetResultSchema,
    policy: { effect: "write", retry: "never" },
    create: () => ({
      type: "reward-viewer-reset",
      provider: "twitch",
      accountId: "",
      scope: "reward",
      rewardId: "",
      userId: "{{userId}}",
    }),
  },
  "reward-counter-reset": {
    group: "rewards",
    capacity: (_operation) => rewardCounterResetResultCapacity,
    preview: (_operation) => rewardCounterResetExample,
    execution: {
      twitch: "prepared",
      kick: "prepared",
    },
    output: RewardCounterResetResultSchema,
    policy: { effect: "write", retry: "never" },
    label: "Reset reward counter",
    create: () => ({
      provider: "twitch",
      type: "reward-counter-reset",
      rewardId: "",
    }),
  },
  "reward-user-counters-reset": {
    group: "rewards",
    capacity: (_operation) => rewardCounterResetResultCapacity,
    preview: (_operation) => rewardCounterResetExample,
    execution: {
      twitch: "prepared",
      kick: "prepared",
    },
    output: RewardCounterResetResultSchema,
    policy: { effect: "write", retry: "never" },
    label: "Reset reward user counters",
    create: () => ({
      provider: "twitch",
      type: "reward-user-counters-reset",
      rewardId: "",
    }),
  },
  "reward-configure": {
    group: "rewards",
    capacity: (operation) =>
      operation.provider === "kick"
        ? kickRewardCapacity({ ...operation, provider: "kick" })
        : twitchRewardConfigureResultCapacity,
    preview: (operation) =>
      operation.provider === "kick"
        ? kickRewardPreview({ ...operation, provider: "kick" })
        : twitchRewardConfigureExample,
    execution: {
      twitch: "prepared",
      kick: "owned",
    },
    output: Schema.Union([
      TwitchRewardConfigureResultSchema,
      KickRewardWriteResultSchema,
    ]),
    policy: { effect: "write", retry: "never" },
    label: "Configure rewards",
    create: () => ({
      provider: "twitch",
      type: "reward-configure",
      configured: [{ rewardId: "", enabled: true }],
      disableUnconfigured: false,
    }),
  },
  "reward-group-enabled": {
    group: "rewards",
    capacity: (_operation) => rewardGroupResultCapacity,
    preview: (_operation) => rewardGroupExample,
    execution: {
      twitch: "prepared",
      kick: "prepared",
    },
    output: RewardGroupResultSchema,
    policy: { effect: "write", retry: "never" },
    label: "Set reward group enabled state",
    create: () => ({
      type: "reward-group-enabled",
      provider: "twitch",
      group: { type: "id", id: "" },
      state: "enabled",
    }),
  },
  "reward-group-paused": {
    group: "rewards",
    capacity: (_operation) => rewardGroupResultCapacity,
    preview: (_operation) => rewardGroupExample,
    execution: {
      twitch: "prepared",
      kick: "prepared",
    },
    output: RewardGroupResultSchema,
    policy: { effect: "write", retry: "never" },
    label: "Set reward group paused state",
    create: () => ({
      type: "reward-group-paused",
      provider: "twitch",
      group: { type: "id", id: "" },
      state: "paused",
    }),
  },

  "reward-update-details": {
    group: "rewards",
    normalize: (operation) =>
      operation.resolution.mode === "update"
        ? {
            ...operation,
            resolution: {
              ...operation.resolution,
              cost: {
                ...operation.resolution.cost,
                value: resolveTwitchRewardCost(
                  operation.resolution.cost.value,
                  operation.resolution.cost.operator,
                ),
              },
            },
          }
        : operation,
    capacity: (operation) => twitchRewardUpdateResultCapacity(operation),
    preview: (operation) => twitchRewardUpdateExample(operation),
    execution: { twitch: "prepared" },
    output: acknowledged,
    policy: { effect: "write", retry: "never" },
    label: "Update reward details",
    create: () => ({
      provider: "twitch",
      type: "reward-update-details",
      rewardId: "",
      resolution: {
        mode: "update",
        title: "",
        prompt: "",
        cost: { operator: "set", value: 500 },
      },
    }),
  },
  "reward-title": {
    group: "rewards",
    capacity: (_operation) => twitchRewardTextResultCapacity,
    preview: (_operation) => twitchRewardTextExample,
    execution: { twitch: "prepared" },
    output: acknowledged,
    policy: { effect: "write", retry: "never" },
    label: "Set reward title",
    create: () => ({
      type: "reward-title",
      provider: "twitch",
      rewardId: "",
      resolution: { mode: "set", value: "" },
    }),
  },
  "reward-prompt": {
    group: "rewards",
    capacity: (_operation) => twitchRewardTextResultCapacity,
    preview: (_operation) => twitchRewardTextExample,
    execution: { twitch: "prepared" },
    output: acknowledged,
    policy: { effect: "write", retry: "never" },
    label: "Set reward prompt",
    create: () => ({
      type: "reward-prompt",
      provider: "twitch",
      rewardId: "",
      resolution: { mode: "set", value: "" },
    }),
  },
  "reward-cooldown": {
    group: "rewards",
    normalize: (operation) => ({
      ...operation,
      seconds: resolveTwitchRewardCooldown(operation.seconds, operation.mode),
    }),
    capacity: (_operation) => twitchRewardCooldownResultCapacity,
    preview: (_operation) => twitchRewardCooldownExample,
    execution: { twitch: "prepared" },
    output: acknowledged,
    policy: { effect: "write", retry: "never" },
    label: "Set reward cooldown",
    create: () => ({
      type: "reward-cooldown",
      provider: "twitch",
      rewardId: "",
      mode: "set",
      seconds: 0,
    }),
  },
  "reward-cost": {
    group: "rewards",
    normalize: (operation) => ({
      ...operation,
      cost: resolveTwitchRewardCost(operation.cost, operation.operator),
    }),
    capacity: (_operation) => twitchRewardCostResultCapacity,
    preview: (_operation) => twitchRewardCostExample,
    execution: { twitch: "prepared" },
    output: acknowledged,
    policy: { effect: "write", retry: "never" },
    label: "Set reward cost",
    create: () => ({
      type: "reward-cost",
      provider: "twitch",
      rewardId: "",
      operator: "set",
      cost: 1,
    }),
  },
  "reward-color": {
    group: "rewards",
    normalize: (operation) =>
      operation.color.type === "hex"
        ? {
            ...operation,
            color: {
              type: "hex",
              value: resolveTwitchRewardColor(operation.color.value),
            },
          }
        : operation,
    capacity: (_operation) => twitchRewardColorResultCapacity,
    preview: (_operation) => twitchRewardColorExample,
    execution: { twitch: "prepared" },
    output: acknowledged,
    policy: { effect: "write", retry: "never" },
    label: "Set reward color",
    create: () => ({
      type: "reward-color",
      provider: "twitch",
      rewardId: "",
      color: { type: "hex", value: "#9146FF" },
    }),
  },
  "reward-max-per-stream": {
    group: "rewards",
    normalize: (operation) => ({
      ...operation,
      redeems: resolveTwitchRewardRedeems(operation.redeems, operation.mode),
    }),
    capacity: (_operation) => twitchRewardLimitResultCapacity,
    preview: (_operation) => twitchRewardLimitExample,
    execution: { twitch: "prepared" },
    output: acknowledged,
    policy: { effect: "write", retry: "never" },
    label: "Set reward stream limit",
    create: () => ({
      type: "reward-max-per-stream",
      provider: "twitch",
      rewardId: "",
      mode: "set",
      redeems: 0,
    }),
  },
  "reward-max-per-user-per-stream": {
    group: "rewards",
    normalize: (operation) => ({
      ...operation,
      redeems: resolveTwitchRewardRedeems(operation.redeems, operation.mode),
    }),
    capacity: (_operation) => twitchRewardLimitResultCapacity,
    preview: (_operation) => twitchRewardLimitExample,
    execution: { twitch: "prepared" },
    output: acknowledged,
    policy: { effect: "write", retry: "never" },
    label: "Set reward user stream limit",
    create: () => ({
      type: "reward-max-per-user-per-stream",
      provider: "twitch",
      rewardId: "",
      mode: "set",
      redeems: 0,
    }),
  },
  "reward-enabled": {
    group: "rewards",
    capacity: (_operation) => twitchRewardStateResultCapacity,
    preview: (_operation) => twitchRewardStateExample,
    execution: { twitch: "prepared" },
    output: acknowledged,
    policy: { effect: "write", retry: "never" },
    label: "Set reward enabled state",
    create: () => ({
      type: "reward-enabled",
      provider: "twitch",
      rewardId: "",
      state: "enabled",
    }),
  },
  "reward-paused": {
    group: "rewards",
    capacity: (_operation) => twitchRewardStateResultCapacity,
    preview: (_operation) => twitchRewardStateExample,
    execution: { twitch: "prepared" },
    output: acknowledged,
    policy: { effect: "write", retry: "never" },
    label: "Set reward paused state",
    create: () => ({
      type: "reward-paused",
      provider: "twitch",
      rewardId: "",
      state: "paused",
    }),
  },
  "reward-get-info": {
    group: "rewards",
    capacity: (operation) =>
      operation.provider === "kick"
        ? kickRewardCapacity({ ...operation, provider: "kick" })
        : twitchRewardInfoResultCapacity(),
    preview: (operation) =>
      operation.provider === "kick"
        ? kickRewardPreview({ ...operation, provider: "kick" })
        : twitchRewardInfoExample,
    execution: {
      twitch: "owned",
      kick: "owned",
    },
    output: Schema.Union([
      TwitchRewardInfoResultSchema,
      KickRewardProfileSchema,
    ]),
    policy: { effect: "read", retry: "safe" },
    label: "Get reward info",
    create: () => ({
      type: "reward-get-info",
      provider: "twitch",
      rewardId: "",
    }),
  },
  "guest-star-session-create": {
    group: "guests",
    normalize: (operation) => normalizeTwitchGuestStarOperation(operation),
    capacity: (operation) => twitchGuestStarResultCapacity(operation),
    preview: (operation) => twitchGuestStarActionExample(operation),
    execution: { twitch: "prepared" },
    output: TwitchGuestStarSessionCreateResultSchema,
    policy: { effect: "write", retry: "never" },
    label: "Create Guest Star session",
    create: () => ({ type: "guest-star-session-create", provider: "twitch" }),
  },
  "guest-star-session-end": {
    group: "guests",
    normalize: (operation) => normalizeTwitchGuestStarOperation(operation),
    capacity: (operation) => twitchGuestStarResultCapacity(operation),
    preview: (operation) => twitchGuestStarActionExample(operation),
    execution: { twitch: "prepared" },
    output: TwitchGuestStarSessionEndResultSchema,
    policy: { effect: "write", retry: "never" },
    label: "End Guest Star session",
    create: () => ({ type: "guest-star-session-end", provider: "twitch" }),
  },
  "guest-star-invite-send": {
    group: "guests",
    normalize: (operation) => normalizeTwitchGuestStarOperation(operation),
    capacity: (operation) => twitchGuestStarResultCapacity(operation),
    preview: (operation) => twitchGuestStarActionExample(operation),
    execution: { twitch: "prepared" },
    output: TwitchGuestStarInviteSendResultSchema,
    policy: { effect: "write", retry: "never" },
    label: "Send Guest Star invite",
    create: () => ({
      type: "guest-star-invite-send",
      provider: "twitch",
      userLogin: "",
    }),
  },
  "guest-star-invite-delete": {
    group: "guests",
    normalize: (operation) => normalizeTwitchGuestStarOperation(operation),
    capacity: (operation) => twitchGuestStarResultCapacity(operation),
    preview: (operation) => twitchGuestStarActionExample(operation),
    execution: { twitch: "prepared" },
    output: TwitchGuestStarInviteDeleteResultSchema,
    policy: { effect: "write", retry: "never" },
    label: "Delete Guest Star invite",
    create: () => ({
      type: "guest-star-invite-delete",
      provider: "twitch",
      userLogin: "",
    }),
  },
  "guest-star-slot-delete": {
    group: "guests",
    normalize: (operation) => normalizeTwitchGuestStarOperation(operation),
    capacity: (operation) => twitchGuestStarResultCapacity(operation),
    preview: (operation) => twitchGuestStarActionExample(operation),
    execution: { twitch: "prepared" },
    output: TwitchGuestStarSlotDeleteResultSchema,
    policy: { effect: "write", retry: "never" },
    label: "Delete Guest Star slot",
    create: () => ({
      type: "guest-star-slot-delete",
      provider: "twitch",
      userLogin: "",
      slot: "1",
    }),
  },
  "guest-star-slot-update": {
    group: "guests",
    normalize: (operation) => normalizeTwitchGuestStarOperation(operation),
    capacity: (operation) => twitchGuestStarResultCapacity(operation),
    preview: (operation) => twitchGuestStarActionExample(operation),
    execution: { twitch: "prepared" },
    output: TwitchGuestStarSlotUpdateResultSchema,
    policy: { effect: "write", retry: "never" },
    label: "Update Guest Star slot",
    create: () => ({
      type: "guest-star-slot-update",
      provider: "twitch",
      sourceSlot: "1",
    }),
  },
  "guest-star-slot-settings-update": {
    group: "guests",
    normalize: (operation) => normalizeTwitchGuestStarOperation(operation),
    capacity: (operation) => twitchGuestStarResultCapacity(operation),
    preview: (operation) => twitchGuestStarActionExample(operation),
    execution: { twitch: "prepared" },
    output: TwitchGuestStarSlotSettingsUpdateResultSchema,
    policy: { effect: "write", retry: "never" },
    label: "Update Guest Star slot settings",
    create: () => ({
      type: "guest-star-slot-settings-update",
      provider: "twitch",
      slot: "1",
    }),
  },
  "guest-star-settings-update": {
    group: "guests",
    normalize: (operation) => normalizeTwitchGuestStarOperation(operation),
    capacity: (operation) => twitchGuestStarResultCapacity(operation),
    preview: (operation) => twitchGuestStarActionExample(operation),
    execution: { twitch: "prepared" },
    output: TwitchGuestStarSettingsUpdateResultSchema,
    policy: { effect: "write", retry: "never" },
    label: "Update Guest Star channel settings",
    create: () => ({ type: "guest-star-settings-update", provider: "twitch" }),
  },
  "guest-star-settings-get": {
    group: "guests",
    capacity: (operation) => twitchGuestStarResultCapacity(operation),
    preview: (operation) => twitchGuestStarActionExample(operation),
    execution: { twitch: "owned" },
    output: TwitchGuestStarSettingsResultSchema,
    policy: { effect: "read", retry: "safe" },
    label: "Get Guest Star settings",
    create: () => ({ type: "guest-star-settings-get", provider: "twitch" }),
  },
  "guest-star-session-get": {
    group: "guests",
    capacity: (operation) => twitchGuestStarResultCapacity(operation),
    preview: (operation) => twitchGuestStarActionExample(operation),
    execution: { twitch: "owned" },
    output: TwitchGuestStarSessionResultSchema,
    policy: { effect: "read", retry: "safe" },
    label: "Get Guest Star session",
    create: () => ({ type: "guest-star-session-get", provider: "twitch" }),
  },
  "guest-star-invites-get": {
    group: "guests",
    capacity: (operation) => twitchGuestStarResultCapacity(operation),
    preview: (operation) => twitchGuestStarActionExample(operation),
    execution: { twitch: "owned" },
    output: TwitchGuestStarInvitesResultSchema,
    policy: { effect: "read", retry: "safe" },
    label: "Get Guest Star invites",
    create: () => ({ type: "guest-star-invites-get", provider: "twitch" }),
  },
  "guest-star-slot-assign": {
    group: "guests",
    normalize: (operation) => normalizeTwitchGuestStarOperation(operation),
    capacity: (operation) => twitchGuestStarResultCapacity(operation),
    preview: (operation) => twitchGuestStarActionExample(operation),
    execution: { twitch: "prepared" },
    output: TwitchGuestStarSlotAssignResultSchema,
    policy: { effect: "write", retry: "never" },
    label: "Assign Guest Star slot",
    create: () => ({
      type: "guest-star-slot-assign",
      provider: "twitch",
      userLogin: "",
      slot: 1,
    }),
  },
  "prediction-get-active": {
    group: "polls",
    capacity: (_operation) => twitchActivePredictionResultCapacity(),
    preview: (_operation) => twitchActivePredictionExample,
    execution: { twitch: "owned" },
    output: TwitchActivePredictionResultSchema,
    policy: { effect: "read", retry: "safe" },
    label: "Get active prediction",
    create: () => ({ type: "prediction-get-active", provider: "twitch" }),
  },
  "user-group-add": {
    group: "audience",
    normalize: (operation) => userGroup(operation),
    capacity: (operation) => userGroupResultCapacity(operation),
    preview: (operation) => userGroupExample(operation),
    execution: {
      twitch: "prepared",
      kick: "prepared",
      youtube: "prepared",
    },
    output: UserGroupAddResultSchema,
    policy: { effect: "write", retry: "never" },
    label: "Add user to group",
    create: () => ({
      type: "user-group-add",
      provider: "twitch",
      userLogin: "{{userName}}",
      groupName: "",
    }),
  },
  "user-group-remove": {
    group: "audience",
    normalize: (operation) => userGroup(operation),
    capacity: (operation) => userGroupResultCapacity(operation),
    preview: (operation) => userGroupExample(operation),
    execution: {
      twitch: "prepared",
      kick: "prepared",
      youtube: "prepared",
    },
    output: UserGroupRemoveResultSchema,
    policy: { effect: "write", retry: "never" },
    label: "Remove user from group",
    create: () => ({
      type: "user-group-remove",
      provider: "twitch",
      userLogin: "{{userName}}",
      groupName: "",
    }),
  },
  "user-group-contains": {
    group: "audience",
    normalize: (operation) => userGroup(operation),
    capacity: (operation) => userGroupResultCapacity(operation),
    preview: (operation) => userGroupExample(operation),
    execution: {
      twitch: "owned",
      kick: "owned",
      youtube: "owned",
    },
    output: UserGroupContainsResultSchema,
    policy: { effect: "read", retry: "safe" },
    label: "User in group",
    create: () => ({
      type: "user-group-contains",
      provider: "twitch",
      userLogin: "{{userName}}",
      groupName: "",
    }),
  },
  "chat-announcement": {
    group: "chat",
    capacity: (operation) => twitchChatResultCapacity(operation),
    preview: (operation) => twitchChatExample(operation),
    execution: { twitch: "prepared" },
    output: TwitchChatAnnouncementResultSchema,
    policy: { effect: "write", retry: "never" },
    label: "Send announcement",
    create: () => ({
      type: "chat-announcement",
      provider: "twitch",
      text: "",
      color: "primary",
    }),
  },
  "chat-pin-get": {
    group: "chat",
    capacity: (operation) => twitchChatResultCapacity(operation),
    preview: (operation) => twitchChatExample(operation),
    execution: { twitch: "owned" },
    output: TwitchPinnedChatResultSchema,
    policy: { effect: "read", retry: "safe" },
    label: "Get pinned chat message",
    create: () => ({ type: "chat-pin-get", provider: "twitch" }),
  },
  "chat-pin": {
    group: "chat",
    normalize: (operation) => ({
      ...operation,
      duration: resolveTwitchPinDuration(operation.duration),
    }),
    capacity: (operation) => twitchChatResultCapacity(operation),
    preview: (operation) => twitchChatExample(operation),
    execution: { twitch: "prepared" },
    output: acknowledged,
    policy: { effect: "write", retry: "never" },
    label: "Pin chat message",
    create: () => ({
      type: "chat-pin",
      provider: "twitch",
      messageId: "{{message_id}}",
      duration: null,
    }),
  },
  "chat-pin-update": {
    group: "chat",
    normalize: (operation) => ({
      ...operation,
      duration: resolveTwitchPinDuration(operation.duration),
    }),
    capacity: (operation) => twitchChatResultCapacity(operation),
    preview: (operation) => twitchChatExample(operation),
    execution: { twitch: "prepared" },
    output: acknowledged,
    policy: { effect: "write", retry: "never" },
    label: "Update pinned message duration",
    create: () => ({
      type: "chat-pin-update",
      provider: "twitch",
      duration: 120,
    }),
  },
  "chat-pin-remove": {
    group: "chat",
    capacity: (operation) => twitchChatResultCapacity(operation),
    preview: (operation) => twitchChatExample(operation),
    execution: { twitch: "prepared" },
    output: acknowledged,
    policy: { effect: "write", retry: "never" },
    label: "Unpin chat message",
    create: () => ({ type: "chat-pin-remove", provider: "twitch" }),
  },
  "present-user-get": {
    group: "audience",
    normalize: (operation) => normalizeTwitchUserSelection(operation),
    capacity: (operation) => twitchPresentUserCapacity(operation),
    preview: (operation) => twitchPresentUserExample(operation),
    execution: { twitch: "prepared" },
    output: TwitchPresentUserResultSchema,
    policy: { effect: "read", retry: "never" },
    label: "Add present user",
    create: () => ({
      type: "present-user-get",
      provider: "twitch",
      index: "",
      mode: "recent",
      withinMinutes: 5,
    }),
  },
  "random-users-get": {
    group: "audience",
    normalize: (operation) => {
      if (operation.provider === "twitch")
        return normalizeTwitchUserSelection(operation);
      const count = resolveKickUserCount(operation.count);
      if (!count) throw new Error("Enter a whole user count from 1 to 100.");
      return {
        ...operation,
        count,
        groups:
          operation.groups.mode === "all"
            ? operation.groups
            : {
                ...operation.groups,
                names: operation.groups.names.map((name) => name.trim()),
              },
      };
    },
    capacity: (operation) =>
      operation.provider === "twitch"
        ? twitchRandomUsersCapacity(operation)
        : kickRandomUsersCapacity(operation),
    preview: (operation) =>
      operation.provider === "twitch"
        ? twitchRandomUsersExample(operation)
        : kickRandomUsersExample(operation),
    execution: {
      kick: "prepared",
      twitch: "prepared",
    },
    output: Schema.Union([
      KickRandomUsersResultSchema,
      TwitchRandomUsersResultSchema,
    ]),
    policy: { effect: "read", retry: "never" },
    label: "Add random users",
    create: () => ({
      type: "random-users-get",
      provider: "kick",
      count: 1,
      presentOnly: false,
      withinMinutes: 5,
      groups: { mode: "all" },
    }),
  },
  "broadcaster-info-get": {
    group: "channel",
    capacity: (operation) =>
      operation.provider === "youtube"
        ? youtubeBroadcasterInfoResultCapacity
        : operation.provider === "kick"
          ? kickBroadcasterInfoResultCapacity
          : twitchBroadcasterInfoResultCapacity,
    preview: (operation) =>
      operation.provider === "youtube"
        ? youtubeBroadcasterInfoExample
        : operation.provider === "kick"
          ? kickBroadcasterInfoExample
          : twitchBroadcasterInfoExample,
    execution: {
      twitch: "owned",
      kick: "owned",
      youtube: "owned",
    },
    output: Schema.Union([
      TwitchBroadcasterInfoResultSchema,
      KickBroadcasterInfoResultSchema,
      YoutubeBroadcasterInfoResultSchema,
    ]),
    policy: { effect: "read", retry: "safe" },
    label: "Add broadcaster information",
    create: () => ({ type: "broadcaster-info-get", provider: "twitch" }),
  },
  "user-info-get": {
    group: "audience",
    normalize: (operation) => {
      const target = providerUserTarget(operation.provider, operation);
      if (!target)
        throw new Error(
          "Enter a stable numeric user ID or an exact provider login.",
        );
      return target.type === "login" && operation.userLogin !== undefined
        ? { ...operation, userLogin: target.login }
        : operation;
    },
    capacity: (operation) =>
      operation.provider === "kick"
        ? kickUserInfoResultCapacity
        : twitchUserInfoResultCapacity,
    preview: (operation) =>
      operation.provider === "kick"
        ? kickUserInfoExample
        : twitchUserInfoExample,
    execution: {
      twitch: "owned",
      kick: "owned",
    },
    output: Schema.Union([
      TwitchUserInfoResultSchema,
      KickUserInfoResultSchema,
    ]),
    policy: { effect: "read", retry: "safe" },
    label: "Get user info for target",
    create: () => ({
      type: "user-info-get",
      provider: "twitch",
      userLogin: "{{userName}}",
    }),
  },
  "actor-get": {
    group: "audience",
    capacity: () => ({
      provider: "youtube",
      role: "broadcaster",
      accountId: "x".repeat(512),
      actorId: "x".repeat(512),
      channelId: "x".repeat(512),
      displayName: "x".repeat(512),
      connected: false,
      receiving: false,
      canModerate: false,
      canManageChat: false,
      canWhisper: false,
    }),
    preview: (op) => ({
      provider: op.provider,
      role: op.role,
      accountId: "123",
      actorId: op.role === "bot" ? "456" : "123",
      channelId: op.provider === "youtube" ? "liveChat" : "123",
      displayName: op.role === "bot" ? "Chat bot" : "Broadcaster",
      connected: true,
      receiving: true,
      canModerate: true,
      canManageChat: true,
      canWhisper: op.provider === "twitch",
    }),
    execution: { twitch: "owned", kick: "owned", youtube: "owned" },
    output: Schema.Struct({
      provider: Schema.Literals(["twitch", "kick", "youtube"]),
      role: Schema.Literals(["broadcaster", "bot"]),
      accountId: Schema.String,
      actorId: Schema.String,
      channelId: Schema.String,
      displayName: Schema.String,
      connected: Schema.Boolean,
      receiving: Schema.Boolean,
      canModerate: Schema.Boolean,
      canManageChat: Schema.Boolean,
      canWhisper: Schema.Boolean,
    }),
    policy: { effect: "read", retry: "safe" },
    label: "Read acting account",
    create: () => ({ type: "actor-get", provider: "twitch", role: "bot" }),
  },
  "actor-control": {
    group: "moderation",
    capacity: () => ({
      acknowledged: true,
      accountId: "x".repeat(512),
      actorId: "x".repeat(512),
      action: "clear-chat",
    }),
    preview: (op) => ({
      acknowledged: true,
      accountId: op.accountId,
      actorId: op.actorId,
      action: op.action,
    }),
    execution: { twitch: "prepared", kick: "prepared", youtube: "prepared" },
    output: Schema.Struct({
      acknowledged: Schema.Boolean,
      accountId: Schema.String,
      actorId: Schema.String,
      action: Schema.Literals([
        "ban",
        "timeout",
        "unban",
        "whisper",
        "clear-chat",
      ]),
    }),
    policy: { effect: "write", retry: "never" },
    label: "Act as a selected account",
    create: () => ({
      type: "actor-control",
      provider: "twitch",
      role: "bot",
      action: "timeout",
      actorId: "",
      accountId: "",
      userId: "{{userId}}",
      duration: 600,
    }),
  },
  "viewer-resolve": {
    group: "audience",
    capacity: () => ({
      platform: "youtube",
      accountId: "x".repeat(200),
      userId: "x".repeat(200),
      userIds: ["x".repeat(200)],
    }),
    preview: (op) => ({
      platform: op.provider,
      accountId: "123",
      userId: "456",
      userIds: ["456"],
    }),
    execution: { twitch: "owned", kick: "owned", youtube: "owned" },
    output: Schema.Struct({
      platform: Schema.Literals(["twitch", "kick", "youtube"]),
      accountId: Schema.String,
      userId: Schema.String,
      userIds: Schema.Array(Schema.String).check(Schema.isBetweenLength(1, 1)),
    }),
    policy: { effect: "read", retry: "safe" },
    label: "Resolve viewer ID",
    create: () => ({
      type: "viewer-resolve",
      provider: "twitch",
      accountId: "",
      lookup: "id",
      value: "{{userId}}",
    }),
  },
  "twitch-roster-list": {
    group: "audience",
    capacity: () => inventoryExamples.roster,
    preview: (op) => ({ ...inventoryExamples.roster, role: op.role }),
    execution: { twitch: "owned" },
    output: TwitchRosterPageSchema,
    policy: { effect: "read", retry: "safe" },
    label: "List moderators or VIPs",
    create: () => ({
      type: "twitch-roster-list",
      provider: "twitch",
      accountId: "",
      role: "moderator",
    }),
  },
  "reward-list": {
    group: "rewards",
    capacity: () => inventoryExamples.rewards,
    preview: (op) => ({
      ...inventoryExamples.rewards,
      provider: op.provider,
      rewards: inventoryExamples.rewards.rewards.map((row) => ({
        ...row,
        manageable: op.provider === "twitch" ? true : null,
      })),
    }),
    execution: { twitch: "owned", kick: "owned" },
    output: RewardInventoryPageSchema,
    policy: { effect: "read", retry: "safe" },
    label: "List channel rewards",
    create: () => ({ type: "reward-list", provider: "twitch", accountId: "" }),
  },
  "youtube-broadcast-update": {
    group: "channel",
    capacity: () => youtubeMetadataResultCapacity,
    preview: () => undefined,
    execution: { youtube: "prepared" },
    output: metadataResult,
    policy: { effect: "write", retry: "never" },
    label: "Update broadcast details",
    create: () => ({
      type: "youtube-broadcast-update",
      provider: "youtube",
      accountId: "",
      broadcastId: "",
    }),
  },
  "youtube-broadcasts-list": {
    group: "channel",
    capacity: () => inventoryExamples.broadcasts,
    preview: () => inventoryExamples.broadcasts,
    execution: { youtube: "owned" },
    output: YoutubeBroadcastPageSchema,
    policy: { effect: "read", retry: "safe" },
    label: "List monitored broadcasts",
    create: () => ({
      type: "youtube-broadcasts-list",
      provider: "youtube",
      accountId: "",
    }),
  },
  "team-info-get": {
    group: "audience",
    normalize: (operation) => login(operation),
    capacity: (_operation) => twitchTeamInfoResultCapacity,
    preview: (_operation) => twitchTeamInfoExample,
    execution: { twitch: "owned" },
    output: TwitchTeamInfoResultSchema,
    policy: { effect: "read", retry: "safe" },
    label: "Get team info",
    create: () => ({ type: "team-info-get", provider: "twitch" }),
  },
  "follow-age-get": {
    group: "audience",
    normalize: (operation) => login(operation),
    capacity: (_operation) => twitchFollowAgeResultCapacity,
    preview: (_operation) => twitchFollowAgeExample,
    execution: { twitch: "owned" },
    output: TwitchFollowAgeResultSchema,
    policy: { effect: "read", retry: "safe" },
    label: "Get follow age",
    create: () => ({
      type: "follow-age-get",
      provider: "twitch",
      userId: "{{userId}}",
    }),
  },
  "chat-clear": {
    group: "chat",
    capacity: (_operation) => twitchClearChatResultCapacity,
    preview: (_operation) => twitchClearChatExample,
    execution: { twitch: "prepared" },
    output: TwitchClearChatResultSchema,
    policy: { effect: "write", retry: "never" },
    label: "Clear chat messages",
    create: () => ({ type: "chat-clear", provider: "twitch" }),
  },
  "tag-set": {
    group: "channel",
    capacity: (_operation) => twitchTagsResultCapacity,
    preview: (_operation) => twitchTagsExample,
    execution: { twitch: "prepared" },
    output: TwitchTagsResultSchema,
    policy: { effect: "write", retry: "never" },
    label: "Set channel tags",
    create: () => ({ type: "tag-set", provider: "twitch", tags: [] }),
  },
  "tag-clear": {
    group: "channel",
    capacity: (_operation) => twitchTagsResultCapacity,
    preview: (_operation) => twitchTagsExample,
    execution: { twitch: "prepared" },
    output: TwitchTagsResultSchema,
    policy: { effect: "write", retry: "never" },
    label: "Clear channel tags",
    create: () => ({ type: "tag-clear", provider: "twitch" }),
  },
  "tag-add": {
    group: "channel",
    capacity: (_operation) => twitchTagsResultCapacity,
    preview: (_operation) => twitchTagsExample,
    execution: { twitch: "prepared" },
    output: TwitchTagsResultSchema,
    policy: { effect: "write", retry: "never" },
    label: "Add channel tag",
    create: () => ({ type: "tag-add", provider: "twitch", tag: "" }),
  },
  "tag-remove": {
    group: "channel",
    capacity: (_operation) => twitchTagsResultCapacity,
    preview: (_operation) => twitchTagsExample,
    execution: { twitch: "prepared" },
    output: TwitchTagsResultSchema,
    policy: { effect: "write", retry: "never" },
    label: "Remove channel tag",
    create: () => ({ type: "tag-remove", provider: "twitch", tag: "" }),
  },
  "stream-marker-create": {
    group: "channel",
    capacity: (_operation) => twitchStreamMarkerResultCapacity,
    preview: (_operation) => twitchStreamMarkerExample,
    execution: { twitch: "prepared" },
    output: TwitchStreamMarkerResultSchema,
    policy: { effect: "write", retry: "never" },
    label: "Create stream marker",
    create: () => ({
      type: "stream-marker-create",
      provider: "twitch",
      description: "",
    }),
  },
  "branded-content": {
    group: "channel",
    capacity: (_operation) => twitchBrandedContentResultCapacity,
    preview: (_operation) => twitchBrandedContentExample,
    execution: { twitch: "prepared" },
    output: TwitchBrandedContentResultSchema,
    policy: { effect: "write", retry: "never" },
    label: "Set branded content",
    create: () => ({
      type: "branded-content",
      provider: "twitch",
      state: "enabled",
    }),
  },
  "subscriber-count-get": {
    group: "audience",
    capacity: (_operation) => twitchSubscriberCountResultCapacity,
    preview: (_operation) => twitchSubscriberCountExample,
    execution: { twitch: "owned" },
    output: TwitchSubscriberCountResultSchema,
    policy: { effect: "read", retry: "safe" },
    label: "Get subscriber count",
    create: () => ({ type: "subscriber-count-get", provider: "twitch" }),
  },
  "latest-follower-get": {
    group: "audience",
    capacity: (_operation) => twitchLatestFollowerResultCapacity,
    preview: (_operation) => twitchLatestFollowerExample,
    execution: { twitch: "owned" },
    output: TwitchLatestFollowerResultSchema,
    policy: { effect: "read", retry: "safe" },
    label: "Get latest follower",
    create: () => ({ type: "latest-follower-get", provider: "twitch" }),
  },
  "latest-subscriber-get": {
    group: "audience",
    capacity: (_operation) => twitchLatestSubscriberResultCapacity,
    preview: (_operation) => twitchLatestSubscriberExample,
    execution: { twitch: "owned" },
    output: TwitchLatestSubscriberResultSchema,
    policy: { effect: "read", retry: "safe" },
    label: "Get latest subscriber",
    create: () => ({ type: "latest-subscriber-get", provider: "twitch" }),
  },
  "sub-counter-get": {
    group: "audience",
    capacity: (_operation) => twitchSubCounterGetResultCapacity,
    preview: (_operation) => twitchSubCounterGetExample,
    execution: { twitch: "owned" },
    output: TwitchSubCounterGetResultSchema,
    policy: { effect: "read", retry: "safe" },
    label: "Get sub counter",
    create: () => ({ type: "sub-counter-get", provider: "twitch" }),
  },
  "sub-counter-set": {
    group: "audience",
    normalize: (operation) => normalizeTwitchSubCounterSet(operation),
    capacity: (_operation) => twitchSubCounterSetResultCapacity,
    preview: (_operation) => twitchSubCounterSetExample,
    execution: { twitch: "prepared" },
    output: TwitchSubCounterSetResultSchema,
    policy: { effect: "write", retry: "never" },
    label: "Set sub counter",
    create: () => ({ type: "sub-counter-set", provider: "twitch", count: "" }),
  },
  "follower-count-get": {
    group: "audience",
    capacity: (_operation) => twitchFollowerCountResultCapacity,
    preview: (_operation) => twitchFollowerCountExample,
    execution: { twitch: "owned" },
    output: TwitchFollowerCountResultSchema,
    policy: { effect: "read", retry: "safe" },
    label: "Get follower count",
    create: () => ({ type: "follower-count-get", provider: "twitch" }),
  },
  "twitch-streams-get": {
    group: "channel",
    capacity: () => twitchStreamsExample,
    preview: () => twitchStreamsExample,
    execution: { twitch: "owned" },
    output: TwitchStreamsResultSchema,
    policy: { effect: "read", retry: "safe" },
    label: "Find live Twitch streams",
    create: () => ({
      type: "twitch-streams-get",
      provider: "twitch",
      by: "user",
      query: "{{userId}}",
      language: "",
      cursor: "",
    }),
  },
  "twitch-channel-get": {
    group: "channel",
    capacity: () => twitchLibraryExamples["twitch-channel-get"],
    preview: () => twitchLibraryExamples["twitch-channel-get"],
    execution: { twitch: "owned" },
    output: TwitchLibraryResult["twitch-channel-get"],
    policy: { effect: "read", retry: "safe" },
    label: "Get Twitch channel category and language",
    create: () => ({
      type: "twitch-channel-get",
      provider: "twitch",
      broadcasterId: "{{userId}}",
    }),
  },
  "followed-streams-get": {
    group: "channel",
    capacity: () => twitchStreamsExample,
    preview: () => twitchStreamsExample,
    execution: { twitch: "owned" },
    output: TwitchStreamsResultSchema,
    policy: { effect: "read", retry: "safe" },
    label: "Get followed live streams",
    create: () => ({
      type: "followed-streams-get",
      provider: "twitch",
      cursor: "",
    }),
  },
  "viewer-count-get": {
    group: "channel",
    capacity: (_operation) => twitchViewerCountResultCapacity,
    preview: (_operation) => twitchViewerCountExample,
    execution: { twitch: "owned" },
    output: TwitchViewerCountResultSchema,
    policy: { effect: "read", retry: "safe" },
    label: "Get viewer count",
    create: () => ({ type: "viewer-count-get", provider: "twitch" }),
  },
  "charity-get-active": {
    group: "channel",
    capacity: (_operation) => twitchActiveCharityResultCapacity(),
    preview: (_operation) => twitchActiveCharityExample,
    execution: { twitch: "owned" },
    output: TwitchActiveCharityResultSchema,
    policy: { effect: "read", retry: "safe" },
    label: "Get active charity campaign",
    create: () => ({ type: "charity-get-active", provider: "twitch" }),
  },
  "poll-get-active": {
    group: "polls",
    capacity: (_operation) => twitchActivePollResultCapacity(),
    preview: (_operation) => twitchActivePollExample,
    execution: { twitch: "owned" },
    output: TwitchActivePollResultSchema,
    policy: { effect: "read", retry: "safe" },
    label: "Get active poll",
    create: () => ({ type: "poll-get-active", provider: "twitch" }),
  },
  "suspicious-status": {
    group: "moderation",
    normalize: (operation) => login(operation),
    capacity: (_operation) => ({
      acknowledged: false,
    }),
    preview: (_operation) => ({
      acknowledged: true,
    }),
    execution: { twitch: "prepared" },
    output: acknowledged,
    policy: { effect: "write", retry: "never" },
    label: "Set suspicious status",
    create: () => ({
      type: "suspicious-status",
      provider: "twitch",
      status: "monitored",
      userLogin: "{{username}}",
    }),
  },
  "role-update": {
    group: "moderation",
    normalize: (operation) => login(operation),
    capacity: (_operation) => ({
      acknowledged: false,
    }),
    preview: (_operation) => ({
      acknowledged: true,
    }),
    execution: { twitch: "prepared" },
    output: acknowledged,
    policy: { effect: "write", retry: "never" },
    label: "Update Twitch role",
    create: () => ({
      type: "role-update",
      provider: "twitch",
      role: "moderator",
      action: "add",
      userLogin: "{{username}}",
    }),
  },
  warn: {
    group: "moderation",
    normalize: (operation) => validateWarning(operation),
    capacity: (_operation) => twitchWarnResultCapacity,
    preview: (_operation) => twitchWarnExample,
    execution: { twitch: "prepared" },
    output: Schema.Struct({
      warnedResult: Schema.Boolean,
      warnedUser: Schema.String,
      warnedUserId: Schema.String,
      warnedUserName: Schema.String,
      warnedUserType: Schema.String,
    }),
    policy: { effect: "write", retry: "never" },
    label: "Warn Twitch user",
    create: () => ({
      type: "warn",
      provider: "twitch",
      userLogin: "{{username}}",
      reason: "",
    }),
  },
  "raid-start": {
    group: "channel",
    normalize: (operation) => login(operation),
    capacity: (operation) => twitchRaidResultCapacity(operation),
    preview: (operation) => twitchRaidExample(operation),
    execution: { twitch: "prepared" },
    output: TwitchRaidStartResultSchema,
    policy: { effect: "write", retry: "never" },
    label: "Start Twitch raid",
    create: () => ({ type: "raid-start", provider: "twitch", userLogin: "" }),
  },
  "raid-cancel": {
    group: "channel",
    capacity: (operation) => twitchRaidResultCapacity(operation),
    preview: (operation) => twitchRaidExample(operation),
    execution: { twitch: "prepared" },
    output: TwitchRaidCancelResultSchema,
    policy: { effect: "write", retry: "never" },
    label: "Cancel pending Twitch raid",
    create: () => ({ type: "raid-cancel", provider: "twitch" }),
  },
  shoutout: {
    group: "channel",
    normalize: (operation) => login(operation),
    capacity: (_operation) => ({
      shoutoutSuccess: false,
      shoutoutStatus: 429,
      shoutoutReason:
        "Twitch rejected the shoutout because of a rate limit or shoutout cooldown.",
    }),
    preview: (_operation) => ({
      shoutoutSuccess: true,
    }),
    execution: { twitch: "prepared" },
    output: Schema.Struct({
      shoutoutSuccess: Schema.Boolean,
      shoutoutStatus: Schema.optional(Schema.Number),
      shoutoutReason: Schema.optional(Schema.String),
    }),
    policy: { effect: "write", retry: "never" },
    label: "Send Twitch shoutout",
    create: () => ({
      type: "shoutout",
      provider: "twitch",
      userLogin: "{{username}}",
    }),
  },
  "shield-mode-get": {
    group: "moderation",
    capacity: (_operation) => twitchShieldModeCapacity,
    preview: (_operation) => twitchShieldModeExample,
    execution: { twitch: "owned" },
    output: TwitchShieldModeResultSchema,
    policy: { effect: "read", retry: "safe" },
    label: "Get Shield Mode status",
    create: () => ({ type: "shield-mode-get", provider: "twitch" }),
  },
  "shield-mode-update": {
    group: "moderation",
    capacity: (_operation) => ({
      acknowledged: false,
      changed: false,
    }),
    preview: (_operation) => ({
      acknowledged: true,
      changed: true,
    }),
    execution: { twitch: "prepared" },
    output: Schema.Struct({
      acknowledged: Schema.Boolean,
      changed: Schema.Boolean,
    }),
    policy: { effect: "write", retry: "never" },
    label: "Update Shield Mode",
    create: () => ({
      type: "shield-mode-update",
      provider: "twitch",
      mode: "on",
    }),
  },
  "ad-schedule": {
    group: "channel",
    capacity: (_operation) => undefined,
    preview: (_operation) => undefined,
    execution: { twitch: "direct" },
    output: adSchedule,
    policy: { effect: "read", retry: "safe" },
    label: "Get ad schedule",
    create: () => ({ type: "ad-schedule", provider: "twitch" }),
  },
  "preroll-free-time": {
    group: "channel",
    capacity: (_operation) => undefined,
    preview: (_operation) => undefined,
    execution: { twitch: "direct" },
    output: Schema.Struct({
      sampled_at: Schema.String,
      preroll_free: Schema.Boolean,
      preroll_free_seconds: Schema.Number,
    }),
    policy: { effect: "read", retry: "safe" },
    label: "Get pre-roll free time",
    create: () => ({ type: "preroll-free-time", provider: "twitch" }),
  },
  commercial: {
    group: "channel",
    capacity: (_operation) => undefined,
    preview: (_operation) => undefined,
    execution: { twitch: "direct" },
    output: Schema.Struct({
      acknowledged: Schema.Boolean,
      details_available: Schema.Boolean,
      duration_seconds: Schema.optional(Schema.Number),
      retry_after_seconds: Schema.optional(Schema.Number),
    }),
    policy: { effect: "write", retry: "never" },
    label: "Run commercial",
    create: () => ({ type: "commercial", provider: "twitch", duration: 60 }),
  },
  "ad-snooze": {
    group: "channel",
    capacity: (_operation) => undefined,
    preview: (_operation) => undefined,
    execution: { twitch: "direct" },
    output: Schema.Struct({
      acknowledged: Schema.Boolean,
      details_available: Schema.Boolean,
      sampled_at: Schema.optional(Schema.String),
      snooze_count: Schema.optional(Schema.Number),
      snooze_refresh_at: Schema.optional(Schema.NullOr(Schema.String)),
      next_ad_at: Schema.optional(Schema.NullOr(Schema.String)),
    }),
    policy: { effect: "write", retry: "never" },
    label: "Snooze next ad",
    create: () => ({ type: "ad-snooze", provider: "twitch" }),
  },
  description: {
    group: "channel",
    capacity: (_operation) => youtubeMetadataResultCapacity,
    preview: (_operation) => undefined,
    execution: { youtube: "owned" },
    output: metadataResult,
    policy: { effect: "write", retry: "never" },
    label: "Set description",
    create: () => ({
      type: "description",
      provider: "youtube",
      description: "",
    }),
  },
  "title-description": {
    group: "channel",
    capacity: (_operation) => youtubeMetadataResultCapacity,
    preview: (_operation) => undefined,
    execution: { youtube: "owned" },
    output: metadataResult,
    policy: { effect: "write", retry: "never" },
    label: "Set title and description",
    create: () => ({
      type: "title-description",
      provider: "youtube",
      text: "",
      description: "",
    }),
  },
  title: {
    group: "channel",
    capacity: (operation) =>
      operation.provider === "twitch"
        ? twitchTitleResultCapacity
        : operation.provider === "youtube"
          ? youtubeMetadataResultCapacity
          : kickTitleExample,
    preview: (operation) =>
      operation.provider === "twitch"
        ? twitchTitleExample
        : operation.provider === "youtube"
          ? undefined
          : kickTitleExample,
    execution: {
      twitch: "prepared",
      youtube: "owned",
      kick: "owned",
    },
    output: Schema.Struct({
      confirmed: Schema.Boolean,
      details_available: Schema.optional(Schema.Boolean),
      video_id: Schema.optional(Schema.String),
      acknowledged: Schema.optional(Schema.Boolean),
      titleSuccess: Schema.optional(Schema.Boolean),
    }),
    policy: { effect: "write", retry: "never" },
    label: "Set stream title",
    create: () => ({ type: "title", provider: "twitch", text: "" }),
  },
  category: {
    group: "channel",
    capacity: (operation) =>
      operation.provider === "twitch"
        ? twitchCategoryResultCapacity
        : operation.provider === "youtube"
          ? youtubeMetadataResultCapacity
          : kickCategoryResultCapacity,
    preview: (operation) =>
      operation.provider === "twitch"
        ? twitchCategoryExample
        : operation.provider === "youtube"
          ? undefined
          : kickCategoryExample,
    execution: {
      twitch: "prepared",
      youtube: "owned",
      kick: "owned",
    },
    output: Schema.Struct({
      confirmed: Schema.Boolean,
      details_available: Schema.optional(Schema.Boolean),
      video_id: Schema.optional(Schema.String),
      gameSuccess: Schema.optional(Schema.Boolean),
      gameId: Schema.optional(Schema.String),
      gameName: Schema.optional(Schema.String),
      gameBoxArt: Schema.optional(Schema.String),
      acknowledged: Schema.optional(Schema.Boolean),
      "category.id": Schema.optional(
        KickCategoryResultSchema.fields["category.id"],
      ),
      "category.name": Schema.optional(
        KickCategoryResultSchema.fields["category.name"],
      ),
      "category.success": Schema.optional(
        KickCategoryResultSchema.fields["category.success"],
      ),
      "category.thumbnail": Schema.optional(
        KickCategoryResultSchema.fields["category.thumbnail"],
      ),
    }),
    policy: { effect: "write", retry: "never" },
    label: "Set category",
    create: () => ({ type: "category", provider: "twitch", categoryId: "" }),
  },
  moderate: {
    group: "moderation",
    normalize: (operation) =>
      operation.provider === "twitch" ? login(operation) : operation,
    capacity: (operation) =>
      operation.provider === "twitch"
        ? twitchBanResultCapacity(operation)
        : operation.provider === "youtube"
          ? {
              confirmed: false,
              acknowledged: false,
              user_id: operation.userId ?? youtubeIdentityCapacity,
              details_available: false,
              ban_id: youtubeIdentityCapacity,
              ...(operation.broadcast?.type === "all" ||
              operation.broadcast?.type === "broadcast"
                ? {
                    selected_count: youtubeModerationBroadcastLimit,
                    acknowledged_count: youtubeModerationBroadcastLimit,
                    broadcasts: Array.from(
                      {
                        length:
                          operation.broadcast.type === "all"
                            ? youtubeModerationBroadcastLimit
                            : 1,
                      },
                      () => ({
                        broadcast_id: youtubeIdentityCapacity,
                        chat_id: youtubeIdentityCapacity,
                        acknowledged: true,
                        details_available: true,
                        ban_id: youtubeIdentityCapacity,
                      }),
                    ),
                  }
                : {}),
            }
          : kickBanCapacity(operation),
    preview: (operation) =>
      operation.provider === "twitch"
        ? twitchBanExample(operation)
        : operation.provider === "youtube"
          ? {
              confirmed: true,
              acknowledged: true,
              user_id: operation.userId ?? "UCpreview",
              details_available: false,
              ...(operation.broadcast?.type === "all" ||
              operation.broadcast?.type === "broadcast"
                ? {
                    selected_count: 1,
                    acknowledged_count: 1,
                    broadcasts: [
                      {
                        broadcast_id:
                          operation.broadcast.type === "broadcast"
                            ? operation.broadcast.broadcastId
                            : "preview-broadcast",
                        chat_id: "preview-chat",
                        acknowledged: true,
                        details_available: false,
                      },
                    ],
                  }
                : {}),
            }
          : kickBanPreview(operation),
    execution: {
      twitch: "prepared",
      kick: "owned",
      youtube: "owned",
    },
    output: Schema.Struct({
      confirmed: Schema.optional(Schema.Boolean),
      effective_action: Schema.optional(
        Schema.Literals(["ban", "timeout", "remove"]),
      ),
      user_login: Schema.optional(Schema.String),
      user_id: Schema.optional(Schema.String),
      acknowledged: Schema.optional(Schema.Boolean),
      ban_id: Schema.optional(Schema.String),
      selected_count: Schema.optional(Schema.Number),
      acknowledged_count: Schema.optional(Schema.Number),
      broadcasts: Schema.optional(
        Schema.Array(YoutubeModerationBroadcastResultSchema).check(
          Schema.isMaxLength(youtubeModerationBroadcastLimit),
        ),
      ),
      details_available: Schema.optional(Schema.Boolean),
      banResult: Schema.optional(Schema.Boolean),
      bannedUser: Schema.optional(Schema.String),
      bannedUserId: Schema.optional(Schema.String),
      bannedUserName: Schema.optional(Schema.String),
      bannedUserType: Schema.optional(Schema.String),
      timeoutResult: Schema.optional(Schema.Boolean),
      timedOutUser: Schema.optional(Schema.String),
      timedOutUserId: Schema.optional(Schema.String),
      timedOutUserName: Schema.optional(Schema.String),
      timedOutUserType: Schema.optional(Schema.String),
      unbanResult: Schema.optional(Schema.Boolean),
      unbannedUser: Schema.optional(Schema.String),
      unbannedUserId: Schema.optional(Schema.String),
      unbannedUserName: Schema.optional(Schema.String),
      unbannedUserType: Schema.optional(Schema.String),
      unTimedOutResult: Schema.optional(Schema.Boolean),
      unTimedOutUser: Schema.optional(Schema.String),
      unTimedOutUserId: Schema.optional(Schema.String),
      unTimedOutUserName: Schema.optional(Schema.String),
      unTimedOutUserType: Schema.optional(Schema.String),
    }),
    policy: { effect: "write", retry: "never" },
    label: "Moderate viewer",
    create: () => ({
      type: "moderate",
      provider: "twitch",
      userId: "{{user_id}}",
      action: "timeout",
      duration: 600,
    }),
  },
  "chat-mode": {
    group: "chat",
    capacity: (_operation) => ({
      confirmed: false,
    }),
    preview: (_operation) => ({
      confirmed: true,
    }),
    execution: { twitch: "prepared" },
    output: Schema.Struct({ confirmed: Schema.Boolean }),
    policy: { effect: "write", retry: "never" },
    label: "Set chat mode",
    create: () => ({
      type: "chat-mode",
      provider: "twitch",
      mode: "slow",
      enabled: true,
    }),
  },
  "reward-create": {
    group: "rewards",
    capacity: (operation) =>
      operation.provider === "kick"
        ? kickRewardCapacity({ ...operation, provider: "kick" })
        : {
            acknowledged: false,
            details_available: false,
            reward_id: "\0".repeat(512),
            title: "\0".repeat(45),
            cost: Number.MAX_SAFE_INTEGER,
            enabled: false,
          },
    preview: (operation) =>
      operation.provider === "kick"
        ? kickRewardPreview({ ...operation, provider: "kick" })
        : {
            acknowledged: true,
            details_available: true,
            reward_id: "reward-example",
            title: operation.title || "New reward",
            cost: operation.cost,
            enabled: operation.enabled,
          },
    execution: {
      twitch: "prepared",
      kick: "owned",
    },
    output: Schema.Union([
      TwitchRewardManagementResultSchema,
      KickRewardWriteResultSchema,
    ]),
    policy: { effect: "write", retry: "never" },
    label: "Create channel reward",
    create: () => ({
      type: "reward-create",
      provider: "twitch",
      title: "",
      cost: 100,
      enabled: true,
    }),
  },
  "reward-delete": {
    group: "rewards",
    capacity: () => ({ acknowledged: false, details_available: false }),
    preview: () => ({ acknowledged: true, details_available: false }),
    execution: { twitch: "prepared" },
    output: TwitchRewardManagementResultSchema,
    policy: { effect: "write", retry: "never" },
    label: "Delete channel reward",
    create: () => ({ type: "reward-delete", provider: "twitch", rewardId: "" }),
  },
  "reward-duplicate": {
    group: "rewards",
    capacity: () => ({
      acknowledged: false,
      details_available: false,
      reward_id: "\0".repeat(512),
      title: "\0".repeat(45),
      cost: Number.MAX_SAFE_INTEGER,
      enabled: false,
    }),
    preview: (operation) => ({
      acknowledged: true,
      details_available: true,
      reward_id: "new-reward-example",
      title: operation.title || "New reward",
      cost: 500,
      enabled: true,
    }),
    execution: { twitch: "prepared" },
    output: TwitchRewardManagementResultSchema,
    policy: { effect: "write", retry: "never" },
    label: "Duplicate channel reward",
    create: () => ({
      type: "reward-duplicate",
      provider: "twitch",
      rewardId: "",
      title: "",
    }),
  },
  "reward-update": {
    group: "rewards",
    capacity: (operation) =>
      isTwitchRewardUpdateOperation(operation)
        ? twitchRewardUpdateResultCapacity(operation)
        : kickRewardCapacity({ ...operation, provider: "kick" }),
    preview: (operation) =>
      isTwitchRewardUpdateOperation(operation)
        ? twitchRewardUpdateExample(operation)
        : kickRewardPreview({ ...operation, provider: "kick" }),
    execution: {
      twitch: "prepared",
      kick: "owned",
    },
    output: Schema.Union([
      rewardResult,
      TwitchRewardUpdateResultSchema,
      KickRewardWriteResultSchema,
    ]),
    policy: { effect: "write", retry: "never" },
    label: "Update channel reward",
    create: () => ({
      type: "reward-update",
      provider: "twitch",
      rewardId: "{{reward_id}}",
      title: "",
      cost: 100,
      enabled: true,
      paused: false,
    }),
  },
  "reward-redemption": {
    group: "rewards",
    capacity: (operation) =>
      operation.provider === "twitch"
        ? twitchRewardRedemptionResultCapacity
        : undefined,
    preview: (operation) =>
      operation.provider === "twitch"
        ? twitchRewardRedemptionExample(operation.status)
        : undefined,
    execution: {
      twitch: "prepared",
      kick: "direct",
    },
    output: Schema.Union([
      TwitchRewardRedemptionResultSchema,
      Schema.Struct({
        reward_id: Schema.String,
        redemption_id: Schema.String,
        status: Schema.String,
      }),
    ]),
    policy: { effect: "write", retry: "never" },
    label: "Resolve redemption",
    create: () => ({
      type: "reward-redemption",
      provider: "twitch",
      rewardId: "{{reward_id}}",
      redemptionId: "{{redemption_id}}",
      status: "fulfilled",
    }),
  },
  "poll-create": {
    group: "polls",
    normalize: (operation) => validatePoll(operation),
    capacity: (operation) =>
      operation.provider === "twitch"
        ? twitchPollCreateResultCapacity
        : youtubePollResultCapacity,
    preview: (operation) =>
      operation.provider === "twitch"
        ? twitchPollCreateExample
        : {
            acknowledged: true,
            details_available: true,
            poll_id: "preview-youtube-poll",
            title: operation.title,
            status: "active",
          },
    execution: {
      twitch: "prepared",
      youtube: "owned",
    },
    output: Schema.Union([
      TwitchPollCreateResultSchema,
      YoutubePollResultSchema,
    ]),
    policy: { effect: "write", retry: "never" },
    label: "Start poll",
    create: () => ({
      type: "poll-create",
      provider: "twitch",
      title: "What should we play next?",
      choices: ["One more round", "Something new"],
      duration: audienceInteractions.polls.defaultDuration,
    }),
  },
  "prediction-resolve-latest": {
    group: "polls",
    normalize: (operation) => ({
      ...operation,
      winner: resolveTwitchPredictionWinner(operation.winner),
    }),
    preparedCapacity: (_operation, plan) => {
      if (plan.kind !== "twitch-prediction-resolve")
        throw new Error("Invalid prepared prediction resolution.");
      return twitchPredictionResolveResultCapacity(plan);
    },
    capacity: (operation) => twitchPredictionResolveInitialCapacity(operation),
    preview: (operation) => twitchPredictionResolveExample(operation),
    execution: { twitch: "prepared" },
    output: TwitchPredictionResolveLatestResultSchema,
    policy: { effect: "write", retry: "never" },
    label: "Resolve latest prediction",
    create: () => ({
      type: "prediction-resolve-latest",
      provider: "twitch",
      winner: { type: "index", index: 0 },
    }),
  },
  "prediction-end-active": {
    group: "polls",
    capacity: (operation) =>
      twitchPredictionEndResultCapacity(
        isTwitchPredictionEndOperation(operation)
          ? twitchPredictionEndOperationStatus(operation)
          : "canceled",
      ),
    preview: (operation) =>
      twitchPredictionEndExample(
        isTwitchPredictionEndOperation(operation)
          ? twitchPredictionEndOperationStatus(operation)
          : "canceled",
      ),
    execution: { twitch: "prepared" },
    output: TwitchPredictionEndResultSchema,
    policy: { effect: "write", retry: "never" },
    label: "End active prediction",
    create: () => ({
      type: "prediction-end-active",
      provider: "twitch",
      status: "locked",
    }),
  },
  "poll-end-active": {
    group: "polls",
    capacity: (_operation) => twitchPollEndResultCapacity,
    preview: (operation) => twitchPollEndExample(operation.status),
    execution: { twitch: "prepared" },
    output: TwitchPollEndResultSchema,
    policy: { effect: "write", retry: "never" },
    label: "End active poll",
    create: () => ({
      type: "poll-end-active",
      provider: "twitch",
      status: "terminated",
    }),
  },
  "poll-end": {
    group: "polls",
    capacity: (operation) =>
      operation.provider === "twitch"
        ? twitchPollEndResultCapacity
        : youtubePollResultCapacity,
    preview: (operation) =>
      operation.provider === "twitch"
        ? twitchPollEndExample(operation.status)
        : {
            acknowledged: true,
            details_available: true,
            poll_id: operation.pollId,
            title: "Example poll",
            status: "closed",
          },
    execution: {
      twitch: "prepared",
      youtube: "owned",
    },
    output: Schema.Union([TwitchPollEndResultSchema, YoutubePollResultSchema]),
    policy: { effect: "write", retry: "never" },
    label: "End poll",
    create: () => ({
      type: "poll-end",
      provider: "twitch",
      pollId: "{{result.poll.poll_id}}",
      status: "terminated",
    }),
  },
  "prediction-create": {
    group: "polls",
    capacity: (_operation) => twitchPredictionCreateResultCapacity,
    preview: (_operation) => twitchPredictionCreateExample,
    execution: { twitch: "prepared" },
    output: TwitchPredictionCreateResultSchema,
    policy: { effect: "write", retry: "never" },
    label: "Start prediction",
    create: () => ({
      type: "prediction-create",
      provider: "twitch",
      title: "Will we win this round?",
      outcomes: ["Yes", "No"],
      duration: audienceInteractions.predictions.defaultDuration,
    }),
  },
  "prediction-end": {
    group: "polls",
    capacity: (operation) =>
      isTwitchPredictionResolveOperation(operation)
        ? twitchPredictionResolveInitialCapacity(operation)
        : twitchPredictionEndResultCapacity(
            isTwitchPredictionEndOperation(operation)
              ? twitchPredictionEndOperationStatus(operation)
              : "canceled",
          ),
    preview: (operation) =>
      isTwitchPredictionResolveOperation(operation)
        ? twitchPredictionResolveExample(operation)
        : twitchPredictionEndExample(
            isTwitchPredictionEndOperation(operation)
              ? twitchPredictionEndOperationStatus(operation)
              : "canceled",
          ),
    execution: { twitch: "prepared" },
    output: Schema.Union([
      TwitchPredictionResolveIdResultSchema,
      TwitchPredictionEndResultSchema,
    ]),
    policy: { effect: "write", retry: "never" },
    label: "Resolve prediction",
    create: () => ({
      type: "prediction-end",
      provider: "twitch",
      predictionId: "{{result.prediction.prediction_id}}",
      resolution: { status: "locked" },
    }),
  },
  "twitch-videos-get": {
    group: "channel",
    capacity: () => twitchLibraryExamples["twitch-videos-get"],
    preview: () => twitchLibraryExamples["twitch-videos-get"],
    execution: { twitch: "owned" },
    output: TwitchLibraryResult["twitch-videos-get"],
    policy: { effect: "read", retry: "safe" },
    label: "Get Twitch videos",
    create: () => ({
      type: "twitch-videos-get",
      provider: "twitch",
      userId: "{{userId}}",
      kind: "archive",
      sort: "time",
      period: "all",
      cursor: "",
    }),
  },
  "twitch-followers-get": {
    group: "audience",
    capacity: () => twitchLibraryExamples["twitch-followers-get"],
    preview: () => twitchLibraryExamples["twitch-followers-get"],
    execution: { twitch: "owned" },
    output: TwitchLibraryResult["twitch-followers-get"],
    policy: { effect: "read", retry: "safe" },
    label: "Get Twitch followers",
    create: () => ({
      type: "twitch-followers-get",
      provider: "twitch",
      accountId: "{{broadcaster_user_id}}",
      cursor: "",
    }),
  },
  "twitch-blocked-terms-get": {
    group: "audience",
    capacity: () => twitchLibraryExamples["twitch-blocked-terms-get"],
    preview: () => twitchLibraryExamples["twitch-blocked-terms-get"],
    execution: { twitch: "owned" },
    output: TwitchLibraryResult["twitch-blocked-terms-get"],
    policy: { effect: "read", retry: "safe" },
    label: "Get Twitch blocked terms",
    create: () => ({
      type: "twitch-blocked-terms-get",
      provider: "twitch",
      accountId: "{{broadcaster_user_id}}",
      cursor: "",
    }),
  },
  "twitch-ban-status-get": {
    group: "audience",
    capacity: () => twitchLibraryExamples["twitch-ban-status-get"],
    preview: () => twitchLibraryExamples["twitch-ban-status-get"],
    execution: { twitch: "owned" },
    output: TwitchLibraryResult["twitch-ban-status-get"],
    policy: { effect: "read", retry: "safe" },
    label: "Get Twitch ban status",
    create: () => ({
      type: "twitch-ban-status-get",
      provider: "twitch",
      accountId: "{{broadcaster_user_id}}",
      userId: "{{userId}}",
    }),
  },
  "twitch-chat-settings-get": {
    group: "channel",
    capacity: () => twitchLibraryExamples["twitch-chat-settings-get"],
    preview: () => twitchLibraryExamples["twitch-chat-settings-get"],
    execution: { twitch: "owned" },
    output: TwitchLibraryResult["twitch-chat-settings-get"],
    policy: { effect: "read", retry: "safe" },
    label: "Get Twitch chat settings",
    create: () => ({
      type: "twitch-chat-settings-get",
      provider: "twitch",
      broadcasterId: "{{userId}}",
    }),
  },
  "twitch-automod-decide": {
    group: "moderation",
    capacity: () => ({ acknowledged: true }),
    preview: () => ({ acknowledged: true }),
    execution: { twitch: "prepared" },
    output: Schema.Struct({ acknowledged: Schema.Boolean }),
    policy: { effect: "write", retry: "never" },
    label: "Decide held AutoMod message",
    create: () => ({
      type: "twitch-automod-decide",
      provider: "twitch",
      accountId: "{{broadcaster_user_id}}",
      messageId: "{{message_id}}",
      decision: "deny",
    }),
  },
  "twitch-blocked-term-add": {
    group: "moderation",
    capacity: () => ({ acknowledged: true }),
    preview: () => ({ acknowledged: true }),
    execution: { twitch: "prepared" },
    output: Schema.Struct({ acknowledged: Schema.Boolean }),
    policy: { effect: "write", retry: "never" },
    label: "Add Twitch blocked term",
    create: () => ({
      type: "twitch-blocked-term-add",
      provider: "twitch",
      accountId: "{{broadcaster_user_id}}",
      text: "{{term}}",
    }),
  },
  "twitch-blocked-term-remove": {
    group: "moderation",
    capacity: () => ({ acknowledged: true }),
    preview: () => ({ acknowledged: true }),
    execution: { twitch: "prepared" },
    output: Schema.Struct({ acknowledged: Schema.Boolean }),
    policy: { effect: "write", retry: "never" },
    label: "Remove Twitch blocked term",
    create: () => ({
      type: "twitch-blocked-term-remove",
      provider: "twitch",
      accountId: "{{broadcaster_user_id}}",
      termId: "{{term_id}}",
    }),
  },
  "twitch-whisper-send": {
    group: "chat",
    capacity: () => ({ accepted: true, delivery: "unconfirmed" }),
    preview: () => ({ accepted: true, delivery: "unconfirmed" }),
    execution: { twitch: "prepared" },
    output: Schema.Struct({
      accepted: Schema.Boolean,
      delivery: Schema.Literals(["unconfirmed", "rejected"]),
    }),
    policy: { effect: "write", retry: "never" },
    label: "Send a Twitch whisper",
    create: () => ({
      type: "twitch-whisper-send",
      provider: "twitch",
      accountId: "{{broadcaster_user_id}}",
      userId: "{{userId}}",
      text: "{{message}}",
    }),
  },
  "twitch-bot-identity-get": {
    group: "chat",
    capacity: () => ({ connected: true, accountId: "42", displayName: "Bot" }),
    preview: () => ({ connected: true, accountId: "42", displayName: "Bot" }),
    execution: { twitch: "owned" },
    output: Schema.Struct({
      connected: Schema.Boolean,
      accountId: Schema.String,
      displayName: Schema.String,
    }),
    policy: { effect: "read", retry: "safe" },
    label: "Get connected Twitch bot",
    create: () => ({ type: "twitch-bot-identity-get", provider: "twitch" }),
  },
  "twitch-category-get": {
    group: "channel",
    capacity: () => twitchCategoryLookupCapacity,
    preview: () => twitchCategoryLookupExample,
    execution: { twitch: "owned" },
    output: TwitchCategoryLookupResultSchema,
    policy: { effect: "read", retry: "safe" },
    label: "Get category details",
    create: () => ({
      type: "twitch-category-get",
      provider: "twitch",
      by: "name",
      query: "{{args}}",
    }),
  },
  "clips-get": {
    group: "channel",
    capacity: () => twitchClipsExample,
    preview: () => twitchClipsExample,
    execution: { twitch: "owned" },
    output: TwitchClipsResultSchema,
    policy: { effect: "read", retry: "safe" },
    label: "Get clips",
    create: () => ({
      type: "clips-get",
      provider: "twitch",
      query: { kind: "broadcaster", id: "123" },
      cursor: "",
      limit: 20,
      startedAt: "",
      endedAt: "",
    }),
  },
  "clip-download-urls-get": {
    group: "clips",
    capacity: (_operation) => twitchClipDownloadResultCapacity,
    preview: (_operation) => twitchClipDownloadExample,
    execution: { twitch: "owned" },
    output: TwitchClipDownloadResultSchema,
    policy: { effect: "read", retry: "safe" },
    label: "Get clip download URLs / own channel",
    create: () => ({
      type: "clip-download-urls-get",
      provider: "twitch",
      clipIds: ["{{result.clip.createClipId}}"],
    }),
  },
  "clip-create": {
    group: "clips",
    capacity: (_operation) => twitchClipCreateResultCapacity,
    preview: (_operation) => twitchClipCreateExample,
    execution: { twitch: "prepared" },
    output: TwitchClipCreateResultSchema,
    policy: { effect: "write", retry: "never" },
    label: "Create clip",
    create: () => ({
      type: "clip-create",
      provider: "twitch",
      hasDelay: false,
      title: "",
      duration: 30,
    }),
  },
} satisfies {
  [K in AutomationPlatformOperation["type"]]: {
    normalize?: (
      operation: Extract<AutomationPlatformOperation, { type: K }>,
    ) => AutomationPlatformOperation;
    execution: Record<PlatformProvider<K>, PlatformExecutionMode>;
    capacity: (
      operation: Extract<AutomationPlatformOperation, { type: K }>,
    ) => AutomationRuntimeFields | undefined;
    preparedCapacity?: (
      operation: Extract<AutomationPlatformOperation, { type: K }>,
      plan: PlatformPreparationPlan,
    ) => AutomationRuntimeFields;
    preview: (
      operation: Extract<AutomationPlatformOperation, { type: K }>,
    ) => AutomationRuntimeFields | undefined;
    output: Schema.Top;
    policy: { effect: "read" | "write"; retry: "never" | "safe" };
    group: AutomationPlatformGroup;
    label: string;
    create: () => Extract<AutomationPlatformOperation, { type: K }>;
  };
};

export const platformActionCatalog = bindCatalog(
  AutomationPlatformOperationSchemas,
  definitions,
);

export function platformExecutionOutput(
  operation: AutomationPlatformOperation,
  mode: "capacity" | "preview",
) {
  const policy = platformActionCatalog[operation.type][mode] as (
    operation: AutomationPlatformOperation,
  ) => AutomationRuntimeFields | undefined;
  return policy(operation);
}
import {
  KickRewardProfileSchema,
  KickRewardWriteResultSchema,
  kickRewardPreview,
  kickRewardCapacity,
} from "../kick/kick-rewards";

/** Provider results cross the declared operation boundary before durable receipt storage. */
export function decodePlatformResult(
  operation: AutomationPlatformOperation,
  value: unknown,
): AutomationRuntimeFields {
  return Schema.decodeUnknownSync(AutomationRuntimeFieldsSchema)(
    Schema.decodeUnknownSync(platformActionCatalog[operation.type].output)(
      value,
    ),
  );
}

/** The catalog owns both preflight and prepared-result capacity. */
export function platformPreparationCapacity(
  operation:
    | PreparedPlatformOperation
    | TwitchChatStep
    | YoutubeChatStep
    | (KickChat & { type: "chat" }),
  plan: PlatformPreparationPlan,
): AutomationRuntimeFields {
  if (operation.type === "chat")
    return operation.provider === "youtube"
      ? youtubeChatResultCapacity
      : operation.provider === "kick"
        ? kickChatResultCapacity
        : twitchChatSendResultCapacity;
  const definition = platformActionCatalog[operation.type];
  const capacity =
    "preparedCapacity" in definition
      ? (
          definition.preparedCapacity as (
            operation: AutomationPlatformOperation,
            plan: PlatformPreparationPlan,
          ) => AutomationRuntimeFields
        )(operation, plan)
      : platformExecutionOutput(operation, "capacity");
  if (!capacity)
    throw new Error("Prepared operation must declare result capacity.");
  return capacity;
}
