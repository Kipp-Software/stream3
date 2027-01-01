import {
  powerUpPlanMatches,
  rewardResource,
  type TwitchPowerUpWrite,
  youtubeChatSendPlanMatches,
  type YoutubeChatStep,
  dispatchVariant,
  type VariantHandlers,
  platformPreparationCapacity,
  twitchRewardCreateSettings,
  platformActionCatalog,
  resolveKickUserCount,
  userGroupPlanMatches,
  twitchGuestStarPlanMatches,
  TwitchGuestStarMutationPlanSchema,
  TwitchUserSelectionPlanSchema,
  twitchUserSelectionPlanMatches,
  type TwitchChatStep,
  type KickChat,
  kickChatSendPlanMatches,
  twitchChatSendPlanMatches,
  twitchChatAnnouncementPlanMatches,
  resolveTwitchPinDuration,
  TwitchSubCounterSetPlanSchema,
  twitchSubCounterSetPlanMatches,
  type PreparedPlatformOperation,
  resolveTwitchClipDuration,
  PlatformPreparationPlanSchema,
  type PlatformPreparationPlan,
  normalizeTwitchUserLogin,
  twitchChatModeEffectiveDuration,
  type AutomationPlatformResult,
} from "@stream3/contracts";
import { YoutubeChatWriteError } from "../accounts/youtube-chat-write.ts";

import { KickRandomUsersError } from "../accounts/kick-random-users.ts";
import { TwitchUserSelectionError } from "../accounts/twitch-users.ts";

import { TwitchClipCreateError } from "../accounts/twitch-clips.ts";
import { TwitchChatError } from "../accounts/twitch-chat.ts";
import { KickChatError } from "../accounts/kick-chat.ts";
import { UserGroupError } from "../accounts/user-group-operation.ts";
import { TwitchGuestStarError } from "../accounts/twitch-guest-star.ts";
import { TwitchClearChatError } from "../accounts/twitch-clear-chat.ts";
import { TwitchTagsError } from "../accounts/twitch-tags.ts";
import { TwitchStreamMarkerError } from "../accounts/twitch-stream-marker.ts";
import { TwitchCategoryError } from "../accounts/twitch-category.ts";
import { YoutubeMetadataError } from "../accounts/youtube-metadata.ts";
import { TwitchTitleError } from "../accounts/twitch-title.ts";
import { TwitchBrandedContentError } from "../accounts/twitch-branded-content.ts";
import { RewardCounterResetError } from "../accounts/reward-counter-reset.ts";
import { TwitchSubCounterError } from "../accounts/twitch-sub-counter.ts";
import { TwitchRewardConfigureError } from "../accounts/twitch-reward-configure.ts";
import { RewardGroupError } from "../accounts/reward-group-operation.ts";
import { TwitchRewardUpdateError } from "../accounts/twitch-reward-update.ts";
import { TwitchRewardTextError } from "../accounts/twitch-reward-text.ts";
import { TwitchRewardRedemptionError } from "../accounts/twitch-reward-redemption.ts";
import { TwitchRewardCooldownError } from "../accounts/twitch-reward-cooldown.ts";
import { TwitchRewardCostError } from "../accounts/twitch-reward-cost.ts";

import { TwitchRewardColorError } from "../accounts/twitch-reward-color.ts";
import { TwitchRewardLimitError } from "../accounts/twitch-reward-limits.ts";
import { TwitchRewardStateError } from "../accounts/twitch-reward-state.ts";
import { TwitchRaidError } from "../accounts/twitch-raids.ts";
import { TwitchPredictionResolveError } from "../accounts/twitch-prediction-resolve.ts";

import { TwitchPredictionEndError } from "../accounts/twitch-prediction-end.ts";

import { TwitchPredictionCreateError } from "../accounts/twitch-prediction-create.ts";
import { TwitchPollEndError } from "../accounts/twitch-poll-end.ts";
import { TwitchPollCreateError } from "../accounts/twitch-poll-create.ts";
import { TwitchSuspiciousStatusError } from "../accounts/twitch-suspicious-status.ts";
import { TwitchChatModeError } from "../accounts/twitch-chat-mode.ts";
import { TwitchRoleError } from "../accounts/twitch-role.ts";
import { TwitchBanError } from "../accounts/twitch-ban.ts";
import { TwitchWarnError } from "../accounts/twitch-warn.ts";
import * as Cause from "effect/Cause";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Schema from "effect/Schema";

import { workflow, external } from "@stream3/workflows";
import { OperationError, RequestError } from "@stream3/workflows/errors";
import { TwitchShoutoutError } from "../accounts/twitch-shoutout.ts";
import { TwitchShieldModeError } from "../accounts/twitch-shield.ts";
import type { AutomationActions } from "./actions.ts";
type Observation = NonNullable<
  Parameters<Effect.Success<typeof AutomationActions>["execute"]>[4]
>;
type ChatPreparation =
  | TwitchChatStep
  | YoutubeChatStep
  | (KickChat & { type: "chat" });
type PreparationOperation = PreparedPlatformOperation | ChatPreparation;
type PreparationStrategy = {
  ErrorType: typeof TwitchBanError;
  matches: (plan: PlatformPreparationPlan) => boolean;
};
const prepareGuestStarMutation = (
  operation: Extract<
    PreparationOperation,
    {
      type:
        | "guest-star-slot-assign"
        | "guest-star-session-create"
        | "guest-star-session-end"
        | "guest-star-invite-send"
        | "guest-star-invite-delete"
        | "guest-star-slot-delete"
        | "guest-star-slot-update"
        | "guest-star-slot-settings-update"
        | "guest-star-settings-update";
    }
  >,
): PreparationStrategy => {
  return {
    ErrorType: TwitchGuestStarError,

    matches: (plan) =>
      Schema.is(TwitchGuestStarMutationPlanSchema)(plan) &&
      twitchGuestStarPlanMatches(operation, plan),
  };
};
import { decisionTarget } from "../accounts/twitch-decisions.ts";
const prepareDecision = (
  op: Parameters<typeof decisionTarget>[0],
): PreparationStrategy => ({
  ErrorType: TwitchBanError,
  matches: (plan) =>
    plan.kind === "twitch-decision" &&
    plan.account_id === op.accountId &&
    plan.action === op.type &&
    plan.target === decisionTarget(op) &&
    plan.decision ===
      (op.type === "twitch-automod-decide" ? op.decision : null),
});
const prepareChatPin = (
  operation: Extract<
    PreparationOperation,
    { type: "chat-pin" | "chat-pin-update" | "chat-pin-remove" }
  >,
): PreparationStrategy => {
  return {
    ErrorType: TwitchChatError,

    matches: (plan) =>
      plan.kind === "twitch-chat-pin" &&
      plan.action ===
        (operation.type === "chat-pin"
          ? "pin"
          : operation.type === "chat-pin-update"
            ? "update"
            : "remove") &&
      (operation.type !== "chat-pin" ||
        plan.message_id === operation.messageId) &&
      plan.duration_seconds ===
        (operation.type === "chat-pin-remove"
          ? null
          : resolveTwitchPinDuration(operation.duration)),
  };
};
const prepareUserGroupAdd = (
  operation: Extract<
    PreparationOperation,
    { type: "user-group-add" | "user-group-remove" }
  >,
): PreparationStrategy => {
  return {
    ErrorType: UserGroupError,

    matches: (plan) =>
      (plan.kind === "twitch-user-group" ||
        plan.kind === "twitch-id-user-group" ||
        plan.kind === "kick-id-user-group" ||
        plan.kind === "kick-user-group" ||
        plan.kind === "youtube-user-group") &&
      userGroupPlanMatches(operation, plan),
  };
};
const prepareTagSet = (
  operation: Extract<
    PreparationOperation,
    { type: "tag-set" | "tag-clear" | "tag-add" | "tag-remove" }
  >,
): PreparationStrategy => {
  return {
    ErrorType: TwitchTagsError,

    matches: (plan) =>
      plan.kind === "twitch-tags" &&
      (operation.type === "tag-set"
        ? plan.action === "set" &&
          plan.tags.length === operation.tags.length &&
          plan.tags.every((tag, index) => tag === operation.tags[index])
        : operation.type === "tag-clear"
          ? plan.action === "clear"
          : plan.action === (operation.type === "tag-add" ? "add" : "remove") &&
            plan.tag === operation.tag),
  };
};
const preparePowerUp = (op: TwitchPowerUpWrite): PreparationStrategy => ({
  ErrorType: OperationError,
  matches: (plan) =>
    plan.kind === "twitch-power-up" && powerUpPlanMatches(op, plan),
});
const prepareRewardGroupEnabled = (
  operation: Extract<
    PreparationOperation,
    {
      type:
        | "reward-group-enabled"
        | "reward-group-paused"
        | "power-up-group-enabled"
        | "power-up-group-paused";
    }
  >,
): PreparationStrategy => {
  return {
    ErrorType: RewardGroupError,

    matches: (plan) =>
      (!("accountId" in operation) ||
        ("account_id" in plan && operation.accountId === plan.account_id)) &&
      (plan.kind === "twitch-power-up-group" ||
        plan.kind === "twitch-reward-group" ||
        plan.kind === "kick-reward-group") &&
      plan.kind ===
        (rewardResource(operation) === "twitch-power-up"
          ? "twitch-power-up-group"
          : `${operation.provider}-reward-group`) &&
      plan.action ===
        (operation.type === "reward-group-enabled" ||
        operation.type === "power-up-group-enabled"
          ? "enabled"
          : "paused") &&
      (operation.group.type === "id"
        ? plan.group_id === operation.group.id
        : plan.group_name === operation.group.name) &&
      (operation.state === "toggle"
        ? plan.selection === "toggle"
        : plan.selection === "explicit" &&
          plan.targets.every(
            (t) =>
              t.desired ===
              (operation.state === "enabled" || operation.state === "paused"),
          )),
  };
};
const prepareRewardUpdate = (
  operation: Extract<
    PreparationOperation,
    { type: "reward-update" | "reward-update-details" }
  >,
): PreparationStrategy => {
  return {
    ErrorType: TwitchRewardUpdateError,

    matches: (plan) => {
      if (
        plan.kind !== "twitch-reward-update" ||
        plan.reward_id !== operation.rewardId
      )
        return false;
      if (operation.type === "reward-update")
        return (
          plan.mode === "legacy" &&
          plan.title === operation.title &&
          plan.prompt === (operation.prompt ?? "") &&
          plan.cost === operation.cost &&
          plan.enabled === operation.enabled &&
          plan.paused === operation.paused
        );
      const resolution = operation.resolution;
      if (resolution.mode === "reset")
        return (
          plan.mode === "reset" &&
          plan.baseline_id === resolution.baselineId &&
          plan.revision === resolution.revision
        );
      if (resolution.mode === "settings")
        return (
          plan.mode === "settings" &&
          Object.entries(resolution.settings).every(
            ([key, value]) => Reflect.get(plan.settings, key) === value,
          )
        );
      return (
        plan.mode === "update" &&
        plan.title === resolution.title &&
        plan.prompt === resolution.prompt &&
        plan.cost.operator === resolution.cost.operator &&
        (plan.cost.operator === "set"
          ? plan.cost.desired === resolution.cost.value
          : plan.cost.operand === resolution.cost.value)
      );
    },
  };
};
const prepareRewardTitle = (
  operation: Extract<
    PreparationOperation,
    { type: "reward-title" | "reward-prompt" }
  >,
): PreparationStrategy => {
  return {
    ErrorType: TwitchRewardTextError,

    matches: (plan) =>
      plan.kind === "twitch-reward-text" &&
      plan.action ===
        (operation.type === "reward-title" ? "title" : "prompt") &&
      plan.reward_id === operation.rewardId &&
      plan.mode === operation.resolution.mode &&
      (operation.resolution.mode === "set"
        ? plan.value === operation.resolution.value
        : plan.mode === "reset" &&
          plan.baseline_id === operation.resolution.baselineId &&
          plan.revision === operation.resolution.revision),
  };
};
const prepareRewardCounterReset = (
  operation: Extract<
    PreparationOperation,
    {
      type:
        | "reward-counter-reset"
        | "reward-user-counters-reset"
        | "power-up-counter-reset"
        | "power-up-user-counters-reset";
    }
  >,
): PreparationStrategy => {
  return {
    ErrorType: RewardCounterResetError,

    matches: (plan) =>
      (!("accountId" in operation) ||
        ("account_id" in plan && operation.accountId === plan.account_id)) &&
      (plan.kind === "twitch-power-up-counter-reset" ||
        plan.kind === "twitch-reward-counter-reset" ||
        plan.kind === "kick-reward-counter-reset") &&
      plan.kind ===
        (rewardResource(operation) === "twitch-power-up"
          ? "twitch-power-up-counter-reset"
          : `${operation.provider}-reward-counter-reset`) &&
      plan.reward_id ===
        ("powerUpId" in operation
          ? operation.powerUpId
          : operation.provider === "kick"
            ? operation.rewardId.toUpperCase()
            : operation.rewardId) &&
      plan.dimension ===
        (operation.type === "reward-counter-reset" ||
        operation.type === "power-up-counter-reset"
          ? "total"
          : "users"),
  };
};
const prepareRewardMaxPerStream = (
  operation: Extract<
    PreparationOperation,
    { type: "reward-max-per-stream" | "reward-max-per-user-per-stream" }
  >,
): PreparationStrategy => {
  return {
    ErrorType: TwitchRewardLimitError,

    matches: (plan) =>
      plan.kind === "twitch-reward-limit" &&
      plan.reward_id === operation.rewardId &&
      plan.action ===
        (operation.type === "reward-max-per-stream" ? "stream" : "user") &&
      (operation.mode === "set"
        ? plan.mode === "set" && plan.desired === operation.redeems
        : plan.mode === "add" && plan.delta === operation.redeems),
  };
};
const prepareRewardEnabled = (
  operation: Extract<
    PreparationOperation,
    { type: "reward-enabled" | "reward-paused" }
  >,
): PreparationStrategy => {
  return {
    ErrorType: TwitchRewardStateError,

    matches: (plan) =>
      plan.kind === "twitch-reward-state" &&
      plan.reward_id === operation.rewardId &&
      plan.action ===
        (operation.type === "reward-enabled" ? "enabled" : "paused") &&
      (operation.state === "toggle"
        ? plan.selection === "toggle"
        : plan.selection === "explicit" &&
          plan.desired ===
            (operation.state === "enabled" || operation.state === "paused")),
  };
};
const prepareRaidStart = (
  operation: Extract<
    PreparationOperation,
    { type: "raid-start" | "raid-cancel" }
  >,
): PreparationStrategy => {
  return {
    ErrorType: TwitchRaidError,

    matches: (plan) =>
      plan.kind === "twitch-raid" &&
      (operation.type === "raid-start"
        ? plan.action === "start" &&
          (operation.userId !== undefined
            ? plan.target_id === operation.userId
            : plan.target_login ===
              normalizeTwitchUserLogin(operation.userLogin))
        : plan.action === "cancel"),
  };
};
const preparePredictionEnd = (
  operation: Extract<
    PreparationOperation,
    { type: "prediction-end" | "prediction-end-active" }
  >,
): PreparationStrategy => {
  {
    const selection =
      operation.type === "prediction-end-active"
        ? { status: operation.status }
        : operation.resolution;
    const predictionId =
      operation.type === "prediction-end" ? operation.predictionId : undefined;
    if (selection.status === "resolved") {
      const winningOutcomeId = selection.winningOutcomeId;
      return {
        ErrorType: TwitchPredictionResolveError,

        matches: (plan) =>
          plan.kind === "twitch-prediction-resolve" &&
          plan.selection === "id" &&
          plan.prediction_id === predictionId &&
          plan.winning_outcome_id === winningOutcomeId,
      };
    }
    const status = selection.status;
    return {
      ErrorType: TwitchPredictionEndError,

      matches: (plan) =>
        plan.kind === "twitch-prediction-end" &&
        plan.status === status &&
        (operation.type === "prediction-end"
          ? plan.selection === "id" &&
            plan.prediction_id === operation.predictionId
          : plan.selection === "active"),
    };
  }
};
const preparePollEnd = (
  operation: Extract<
    PreparationOperation,
    { type: "poll-end" | "poll-end-active" }
  >,
): PreparationStrategy => {
  return {
    ErrorType: TwitchPollEndError,

    matches: (plan) =>
      plan.kind === "twitch-poll-end" &&
      plan.status === operation.status &&
      (operation.type === "poll-end"
        ? plan.selection === "id" && plan.poll_id === operation.pollId
        : plan.selection === "active"),
  };
};
/** Exhaustive runtime bindings; output and capacity remain owned by the contract catalog. */
const preparationStrategies = {
  "sub-counter-set": (operation) => {
    return {
      ErrorType: TwitchSubCounterError,

      matches: (plan) =>
        Schema.is(TwitchSubCounterSetPlanSchema)(plan) &&
        twitchSubCounterSetPlanMatches(operation, plan),
    };
  },
  "guest-star-slot-assign": prepareGuestStarMutation,
  "guest-star-session-create": prepareGuestStarMutation,
  "guest-star-session-end": prepareGuestStarMutation,
  "guest-star-invite-send": prepareGuestStarMutation,
  "guest-star-invite-delete": prepareGuestStarMutation,
  "guest-star-slot-delete": prepareGuestStarMutation,
  "guest-star-slot-update": prepareGuestStarMutation,
  "guest-star-slot-settings-update": prepareGuestStarMutation,
  "guest-star-settings-update": prepareGuestStarMutation,
  "random-users-get": (operation) => {
    if (operation.provider === "twitch")
      return {
        ErrorType: TwitchUserSelectionError,

        matches: (plan) =>
          Schema.is(TwitchUserSelectionPlanSchema)(plan) &&
          twitchUserSelectionPlanMatches(operation, plan),
      };
    return {
      ErrorType: KickRandomUsersError,

      matches: (plan) =>
        plan.kind === "kick-random-users" &&
        plan.requested_count === resolveKickUserCount(operation.count) &&
        plan.present_only === operation.presentOnly &&
        plan.within_minutes === operation.withinMinutes &&
        plan.groups.mode === operation.groups.mode &&
        (plan.groups.mode === "all" ||
          (operation.groups.mode !== "all" &&
            plan.groups.names.length === operation.groups.names.length &&
            plan.groups.names.every(
              (name, index) =>
                operation.groups.mode !== "all" &&
                name === operation.groups.names[index]?.trim(),
            ))),
    };
  },
  chat: (operation) => {
    if (operation.provider === "youtube")
      return {
        ErrorType: YoutubeChatWriteError,
        matches: (plan) =>
          plan.kind === "youtube-chat-send" &&
          youtubeChatSendPlanMatches(operation, plan),
      };
    if (operation.provider === "kick")
      return {
        ErrorType: KickChatError,

        matches: (plan) =>
          plan.kind === "kick-chat-send" &&
          kickChatSendPlanMatches(operation, plan),
      };
    return {
      ErrorType: TwitchChatError,

      matches: (plan) =>
        plan.kind === "twitch-chat-send" &&
        twitchChatSendPlanMatches(operation, plan),
    };
  },
  "chat-announcement": (operation) => {
    return {
      ErrorType: TwitchChatError,

      matches: (plan) =>
        plan.kind === "twitch-chat-announcement" &&
        twitchChatAnnouncementPlanMatches(operation, plan),
    };
  },
  "twitch-automod-decide": prepareDecision,
  "twitch-blocked-term-add": prepareDecision,
  "twitch-blocked-term-remove": prepareDecision,
  "actor-control": (op) => ({
    ErrorType: OperationError,
    matches: (plan) =>
      plan.kind === "actor-control" &&
      plan.provider === op.provider &&
      plan.role === op.role &&
      plan.accountId === op.accountId &&
      plan.actorId === op.actorId &&
      plan.action === op.action &&
      plan.channelId ===
        (op.provider === "youtube" ? op.channelId : op.accountId) &&
      plan.userId === ("userId" in op ? op.userId : null) &&
      plan.duration === (op.action === "timeout" ? op.duration : null),
  }),
  "twitch-whisper-send": prepareDecision,
  "chat-pin": prepareChatPin,
  "chat-pin-update": prepareChatPin,
  "chat-pin-remove": prepareChatPin,
  "user-group-add": prepareUserGroupAdd,
  "user-group-remove": prepareUserGroupAdd,
  "chat-clear": (_operation) => {
    return {
      ErrorType: TwitchClearChatError,

      matches: (plan) => plan.kind === "twitch-clear-chat",
    };
  },
  "tag-set": prepareTagSet,
  "tag-clear": prepareTagSet,
  "tag-add": prepareTagSet,
  "tag-remove": prepareTagSet,
  "clip-create": (operation) => {
    return {
      ErrorType: TwitchClipCreateError,

      matches: (plan) =>
        plan.kind === "twitch-clip-create" &&
        plan.has_delay === operation.hasDelay &&
        plan.title === (operation.title ?? "") &&
        plan.duration === resolveTwitchClipDuration(operation.duration),
    };
  },
  "stream-marker-create": (operation) => {
    return {
      ErrorType: TwitchStreamMarkerError,

      matches: (plan) =>
        plan.kind === "twitch-stream-marker" &&
        plan.description === operation.description,
    };
  },
  category: (operation) => {
    return {
      ErrorType: TwitchCategoryError,

      matches: (plan) =>
        plan.kind === "twitch-category" &&
        (operation.categoryName !== undefined
          ? plan.selector.type === "name" &&
            plan.selector.name === operation.categoryName.trim()
          : plan.selector.type === "id" &&
            plan.selector.id === operation.categoryId),
    };
  },
  "youtube-broadcast-update": (operation) => ({
    ErrorType: YoutubeMetadataError,
    matches: (plan) =>
      plan.kind === "youtube-broadcast-update" &&
      plan.account_id === operation.accountId &&
      plan.video_id === operation.broadcastId &&
      plan.changes.title === operation.title &&
      plan.changes.categoryId === operation.categoryId &&
      plan.changes.description === operation.description &&
      plan.changes.privacy === operation.privacy &&
      plan.changes.tags?.mode === operation.tags?.mode &&
      plan.changes.tags?.values.length === operation.tags?.values.length &&
      (!operation.tags ||
        operation.tags.values.every(
          (tag, index) => plan.changes.tags?.values[index] === tag,
        )),
  }),
  title: (operation) => {
    return {
      ErrorType: TwitchTitleError,

      matches: (plan) =>
        plan.kind === "twitch-title" && plan.title === operation.text.trim(),
    };
  },
  "branded-content": (operation) => {
    return {
      ErrorType: TwitchBrandedContentError,

      matches: (plan) =>
        plan.kind === "twitch-branded-content" &&
        (operation.state === "toggle"
          ? plan.selection === "toggle"
          : plan.selection === "explicit" &&
            plan.desired === (operation.state === "enabled")),
    };
  },
  "reward-configure": (operation) => {
    return {
      ErrorType: TwitchRewardConfigureError,

      matches: (plan) => {
        if (
          plan.kind !== "twitch-reward-configure" ||
          plan.disable_unconfigured !== operation.disableUnconfigured
        )
          return false;
        if (
          !operation.configured.every((row) =>
            plan.targets.some(
              (target) =>
                target.reward_id === row.rewardId &&
                target.enabled === row.enabled &&
                target.paused === row.paused,
            ),
          )
        )
          return false;
        return plan.targets.every(
          (target) =>
            operation.configured.some(
              (row) => row.rewardId === target.reward_id,
            ) ||
            (operation.disableUnconfigured &&
              target.enabled === false &&
              target.paused === undefined),
        );
      },
    };
  },
  "power-up-create": preparePowerUp,
  "power-up-update": preparePowerUp,
  "power-up-enabled": preparePowerUp,
  "power-up-paused": preparePowerUp,
  "power-up-group-enabled": prepareRewardGroupEnabled,
  "power-up-group-paused": prepareRewardGroupEnabled,
  "power-up-counter-reset": prepareRewardCounterReset,
  "power-up-user-counters-reset": prepareRewardCounterReset,
  "reward-group-enabled": prepareRewardGroupEnabled,
  "reward-group-paused": prepareRewardGroupEnabled,
  "present-user-get": (operation) => {
    return {
      ErrorType: TwitchUserSelectionError,

      matches: (plan) =>
        Schema.is(TwitchUserSelectionPlanSchema)(plan) &&
        twitchUserSelectionPlanMatches(operation, plan),
    };
  },
  "reward-update": prepareRewardUpdate,
  "reward-create": (operation) => ({
    ErrorType: TwitchRewardUpdateError,
    matches: (plan) =>
      plan.kind === "twitch-reward-create" &&
      Object.entries(twitchRewardCreateSettings(operation)).every(
        ([key, value]) => Reflect.get(plan.settings, key) === value,
      ),
  }),
  "reward-delete": (operation) => ({
    ErrorType: TwitchRewardUpdateError,
    matches: (plan) =>
      plan.kind === "twitch-reward-delete" &&
      plan.reward_id === operation.rewardId,
  }),
  "reward-duplicate": (operation) => ({
    ErrorType: TwitchRewardUpdateError,
    matches: (plan) =>
      plan.kind === "twitch-reward-duplicate" &&
      plan.reward_id === operation.rewardId &&
      plan.title === operation.title &&
      plan.settings.title === operation.title,
  }),
  "reward-update-details": prepareRewardUpdate,
  "reward-title": prepareRewardTitle,
  "reward-prompt": prepareRewardTitle,
  "reward-redemption": (operation) => {
    return {
      ErrorType: TwitchRewardRedemptionError,

      matches: (plan) =>
        plan.kind === "twitch-reward-redemption" &&
        plan.reward_id === operation.rewardId &&
        plan.redemption_id === operation.redemptionId &&
        plan.status === operation.status,
    };
  },
  "reward-cooldown": (operation) => {
    return {
      ErrorType: TwitchRewardCooldownError,

      matches: (plan) =>
        plan.kind === "twitch-reward-cooldown" &&
        plan.reward_id === operation.rewardId &&
        plan.mode === operation.mode &&
        (plan.mode === "set"
          ? plan.desired === operation.seconds
          : plan.delta === operation.seconds),
    };
  },
  "reward-cost": (operation) => {
    return {
      ErrorType: TwitchRewardCostError,

      matches: (plan) =>
        plan.kind === "twitch-reward-cost" &&
        plan.reward_id === operation.rewardId &&
        plan.operator === operation.operator &&
        (plan.operator === "set"
          ? plan.desired === operation.cost
          : plan.operand === operation.cost),
    };
  },
  "reward-viewer-reset": (operation) => ({
    ErrorType: RewardCounterResetError,
    matches: (plan) =>
      plan.kind === "twitch-reward-viewer-reset" &&
      plan.account_id === operation.accountId &&
      plan.user_id === operation.userId &&
      plan.scope === operation.scope &&
      plan.storage === operation.storage &&
      plan.reward_id === operation.rewardId,
  }),
  "reward-counter-reset": prepareRewardCounterReset,
  "reward-user-counters-reset": prepareRewardCounterReset,
  "reward-color": (operation) => {
    return {
      ErrorType: TwitchRewardColorError,

      matches: (plan) =>
        plan.kind === "twitch-reward-color" &&
        plan.reward_id === operation.rewardId &&
        plan.selection === operation.color.type &&
        (operation.color.type === "random" ||
          plan.color === operation.color.value),
    };
  },
  "reward-max-per-stream": prepareRewardMaxPerStream,
  "reward-max-per-user-per-stream": prepareRewardMaxPerStream,
  "reward-enabled": prepareRewardEnabled,
  "reward-paused": prepareRewardEnabled,
  "raid-start": prepareRaidStart,
  "raid-cancel": prepareRaidStart,
  "prediction-resolve-latest": (operation) => {
    return {
      ErrorType: TwitchPredictionResolveError,

      matches: (plan) =>
        plan.kind === "twitch-prediction-resolve" &&
        (operation.winner.type === "index"
          ? plan.selection === "index" && plan.index === operation.winner.index
          : plan.selection === "title" &&
            plan.title === operation.winner.title),
    };
  },
  "prediction-end": preparePredictionEnd,
  "prediction-end-active": preparePredictionEnd,
  "poll-end": preparePollEnd,
  "poll-end-active": preparePollEnd,
  "prediction-create": (operation) => {
    return {
      ErrorType: TwitchPredictionCreateError,

      matches: (plan) =>
        plan.kind === "twitch-prediction-create" &&
        plan.title === operation.title &&
        plan.duration === operation.duration &&
        plan.outcomes.length === operation.outcomes.length &&
        plan.outcomes.every(
          (outcome, index) => outcome === operation.outcomes[index],
        ),
    };
  },
  "poll-create": (operation) => {
    return {
      ErrorType: TwitchPollCreateError,

      matches: (plan) =>
        plan.kind === "twitch-poll-create" &&
        plan.title === operation.title &&
        plan.duration === operation.duration &&
        plan.channel_points_per_vote ===
          (operation.channelPointsPerVote ?? 0) &&
        plan.choices.length === operation.choices.length &&
        plan.choices.every(
          (choice, index) => choice === operation.choices[index],
        ),
    };
  },
  "chat-mode": (operation) => {
    return {
      ErrorType: TwitchChatModeError,

      matches: (plan) =>
        plan.kind === "twitch-chat-mode" &&
        plan.mode === operation.mode &&
        plan.enabled === operation.enabled &&
        plan.effective_duration === twitchChatModeEffectiveDuration(operation),
    };
  },
  "suspicious-status": (operation) => {
    return {
      ErrorType: TwitchSuspiciousStatusError,

      matches: (plan) =>
        plan.kind === "twitch-suspicious-status" &&
        plan.status === operation.status &&
        (operation.userLogin === undefined
          ? plan.target_mode === "id" && plan.target_id === operation.userId
          : plan.target_mode === "login" &&
            plan.target_login ===
              normalizeTwitchUserLogin(operation.userLogin)),
    };
  },
  "role-update": (operation) => {
    return {
      ErrorType: TwitchRoleError,

      matches: (plan) =>
        plan.kind === "twitch-role" &&
        plan.role === operation.role &&
        plan.action === operation.action &&
        (operation.userLogin === undefined
          ? plan.target_mode === "id" && plan.target_id === operation.userId
          : plan.target_mode === "login" &&
            plan.target_login ===
              normalizeTwitchUserLogin(operation.userLogin)),
    };
  },
  moderate: (operation) => {
    return {
      ErrorType: TwitchBanError,

      matches: (plan) =>
        plan.kind === "twitch-ban" &&
        (operation.restoreModerator === true
          ? plan.restoration?.requested === true
          : plan.restoration === undefined) &&
        plan.action === operation.action &&
        plan.effective_duration ===
          (operation.action === "timeout" && operation.duration
            ? operation.duration
            : null) &&
        (operation.userLogin === undefined
          ? plan.target_mode === "id" && plan.target_id === operation.userId
          : plan.target_mode === "login" &&
            plan.target_login ===
              normalizeTwitchUserLogin(operation.userLogin)),
    };
  },
  warn: (operation) => {
    return {
      ErrorType: TwitchWarnError,

      matches: (plan) =>
        plan.kind === "twitch-warn" &&
        plan.target_login === normalizeTwitchUserLogin(operation.userLogin),
    };
  },
  shoutout: (operation) => {
    return {
      ErrorType: TwitchShoutoutError,

      matches: (plan) =>
        plan.kind === "twitch-shoutout" &&
        (operation.userId !== undefined
          ? plan.target_id === operation.userId
          : plan.target_login ===
            normalizeTwitchUserLogin(operation.userLogin)),
    };
  },
  "shield-mode-update": (operation) => {
    return {
      ErrorType: TwitchShieldModeError,

      matches: (plan) =>
        plan.kind === "twitch-shield-mode" &&
        plan.desired ===
          (operation.mode === "toggle"
            ? !plan.initial
            : operation.mode === "on"),
    };
  },
} satisfies VariantHandlers<
  PreparationOperation,
  undefined,
  PreparationStrategy
>;
function preparation(operation: PreparationOperation) {
  return dispatchVariant<PreparationOperation, undefined, PreparationStrategy>(
    preparationStrategies,
    operation,
    undefined,
  );
}

/** One scoped durable permit; no runtime is created in the Promise callback. */
export function observePlatformPreparation(
  operation: PreparedPlatformOperation | ChatPreparation,
  start: (
    prepare: (plan: PlatformPreparationPlan) => Promise<void>,
    signal: AbortSignal,
  ) => Promise<AutomationPlatformResult>,
  observation: Observation | undefined,
  cancellation?: AbortSignal,
) {
  const { ErrorType, matches } = preparation(operation);
  const label =
    operation.type === "chat"
      ? "Chat"
      : platformActionCatalog[operation.type].label;
  return workflow(
    Effect.scoped(
      Effect.gen(function* () {
        if (!observation)
          return yield* Effect.fail(
            new ErrorType("failure", `Run ${label} updates as an automation.`),
          );
        const ready = yield* Deferred.make<PlatformPreparationPlan>();
        const controller = new AbortController();
        let offered = false,
          settled = false,
          finished = false;
        let resolvePermit: (() => void) | undefined,
          rejectPermit: ((error: unknown) => void) | undefined;
        const refuse = (reason?: unknown) => {
          if (settled) return;
          settled = true;
          rejectPermit?.(
            new ErrorType(
              "failure",
              reason instanceof RequestError
                ? reason.message.slice(0, 1600)
                : `${label} preparation was not durably recorded; no update was started.`,
            ),
          );
        };
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            refuse();
            controller.abort();
          }),
        );
        const work = Promise.resolve().then(() =>
          start(
            (value) => {
              if (offered || settled)
                return Promise.reject(
                  new ErrorType(
                    "failure",
                    `${label} preparation is no longer available.`,
                  ),
                );
              offered = true;
              const plan = Schema.decodeUnknownSync(
                PlatformPreparationPlanSchema,
              )(value);
              if (!matches(plan))
                throw new ErrorType(
                  "failure",
                  `Prepared ${label} decision does not match the requested operation.`,
                );
              const permit = new Promise<void>((resolve, reject) => {
                resolvePermit = resolve;
                rejectPermit = reject;
              });
              Deferred.doneUnsafe(ready, Effect.succeed(plan));
              return permit;
            },
            cancellation
              ? AbortSignal.any([controller.signal, cancellation])
              : controller.signal,
          ),
        );
        void work.then(
          () => {
            finished = true;
          },
          () => {
            finished = true;
          },
        );
        const outcome = external(() => work);
        const observe = Effect.gen(function* () {
          const plan = yield* Deferred.await(ready);
          const recorded = yield* Effect.exit(
            observation.prepared(
              plan,
              platformPreparationCapacity(operation, plan),
            ),
          );
          if (Exit.isSuccess(recorded)) {
            if (finished || controller.signal.aborted || cancellation?.aborted)
              refuse();
            else if (!settled) {
              settled = true;
              resolvePermit?.();
            }
          } else refuse(Cause.squash(recorded.cause));
          return yield* outcome;
        }).pipe(
          Effect.ensuring(Effect.sync(() => refuse())),
          Effect.interruptible,
        );
        // An uninterruptible durable commit must settle before scoped cleanup releases the permit.
        return yield* Effect.raceFirst(observe, outcome);
      }),
    ),
  );
}
