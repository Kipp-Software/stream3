import { powerUpRead, powerUpWrite } from "../twitch-custom-power-ups.ts";
import { readTwitchLibrary, twitchLibraryFailure } from "../twitch-library.ts";
import { twitchDecision } from "../twitch-decisions.ts";
import { executeTwitchClips, clipsFailure } from "../twitch-clips-list.ts";
import {
  categoryLookupFailure,
  executeTwitchCategoryLookup,
} from "../twitch-category.ts";
import {
  executeTwitchStreams,
  twitchStreamsFailure,
} from "../twitch-followed-streams.ts";
import {
  type AutomationPlatformResult,
  type TwitchWarnPlan,
  type TwitchBanPlan,
  type TwitchPredictionResolvePlan,
  type TwitchPredictionEndPlan,
  type TwitchPollEndPlan,
} from "@stream3/contracts";
import {
  executeTwitchBrandedContent,
  brandedContentFailure,
} from "../twitch-branded-content.ts";
import {
  executeTwitchSubscriberCount,
  subscriberCountFailure,
} from "../twitch-subscriber-count.ts";
import {
  executeTwitchFollowAge,
  followAgeFailure,
} from "../twitch-follow-age.ts";
import {
  executeTwitchLatestFollower,
  latestFollowerFailure,
} from "../twitch-latest-follower.ts";
import {
  executeTwitchFollowerCount,
  followerCountFailure,
} from "../twitch-follower-count.ts";
import {
  executeTwitchViewerCount,
  viewerCountFailure,
} from "../twitch-viewer-count.ts";
import {
  executeTwitchActiveCharity,
  activeCharityFailure,
} from "../twitch-active-charity.ts";
import {
  executeTwitchRewardCooldown,
  rewardCooldownFailure,
} from "../twitch-reward-cooldown.ts";
import {
  executeTwitchRewardCost,
  rewardCostFailure,
} from "../twitch-reward-cost.ts";
import {
  executeTwitchRewardColor,
  rewardColorFailure,
} from "../twitch-reward-color.ts";
import {
  executeTwitchRewardLimit,
  rewardLimitFailure,
} from "../twitch-reward-limits.ts";
import {
  executeTwitchRewardState,
  rewardStateFailure,
} from "../twitch-reward-state.ts";
import {
  executeTwitchRewardInfo,
  rewardInfoFailure,
} from "../twitch-reward-info.ts";
import { executeTwitchRaid, raidFailure } from "../twitch-raids.ts";
import {
  executeTwitchPredictionResolve,
  predictionResolveDetails,
  predictionResolveFailure,
} from "../twitch-prediction-resolve.ts";
import {
  executeTwitchPredictionEnd,
  predictionEndDetails,
  predictionEndFailure,
} from "../twitch-prediction-end.ts";
import {
  executeTwitchPredictionCreate,
  predictionCreateDetails,
  predictionCreateFailure,
} from "../twitch-prediction-create.ts";
import {
  executeTwitchActivePrediction,
  activePredictionFailure,
} from "../twitch-prediction-active.ts";
import {
  executeTwitchPollEnd,
  pollEndDetails,
  pollEndFailure,
  type TwitchPollEndOperation,
} from "../twitch-poll-end.ts";
import {
  executeTwitchPollCreate,
  pollCreateDetails,
  pollCreateFailure,
} from "../twitch-poll-create.ts";
import {
  executeTwitchActivePoll,
  activePollFailure,
} from "../twitch-poll-active.ts";
import {
  executeTwitchSuspiciousStatus,
  suspiciousStatusFailure,
} from "../twitch-suspicious-status.ts";
import { executeTwitchChatMode, chatModeFailure } from "../twitch-chat-mode.ts";
import { timeoutConfirmation } from "../twitch-restoration-observations.ts";

import type { ModeratorRestorationHooks } from "../moderator-restorations.ts";
import { executeTwitchRole, roleFailure } from "../twitch-role.ts";
import { executeTwitchBan, banFailure, TwitchBanError } from "../twitch-ban.ts";
import { executeTwitchWarn, warnFailure } from "../twitch-warn.ts";
import { executeTwitchShoutout, shoutoutFailure } from "../twitch-shoutout.ts";
import { executeTwitchShield, shieldFailure } from "../twitch-shield.ts";
import { rejectBeforeDispatch, type AccountOperation } from "./authority.ts";
import type {
  ControlSource,
  PlatformHandlers,
  Prepare,
} from "../automation.ts";
import type { AccountOperationOptions } from "./authority.ts";

type Read = Extract<
  AccountOperationOptions<AutomationPlatformResult>,
  { effect: "read" }
>;
type Write = Extract<
  AccountOperationOptions<AutomationPlatformResult>,
  { effect: "write" }
>;

function helix(path: string, method: string): Write["matches"] {
  return (url, init) => {
    const target = new URL(url);
    return (
      target.origin === "https://api.twitch.tv" &&
      target.pathname === "/helix/" + path &&
      init.method === method
    );
  };
}

export function makeTwitchOperations(dependencies: {
  execute: AccountOperation;
  moderatorRestorations?: ModeratorRestorationHooks;
  current: (check: () => void) => () => boolean;
  supersede: (
    accountId: string,
    targetId: string,
    check: () => void,
  ) => Promise<void>;
  changed: () => void;
}) {
  const read = (options: Omit<Read, "provider" | "effect">) =>
    dependencies.execute<AutomationPlatformResult>({
      provider: "twitch",
      effect: "read",
      ...options,
    });
  // Only named targets and the direct command variants below can borrow an
  // existing live/audience journal reservation. Missing preparation grants none.
  const reservation = (source?: ControlSource) =>
    source?.kind === "reserved-direct" ? source.kind : undefined;
  const write = async (
    admission: Prepare | "reserved-direct" | undefined,
    options: Omit<Write, "provider" | "effect">,
  ) => {
    if (!admission)
      return rejectBeforeDispatch(
        options.failure,
        "Run this update as an automation or a reserved command.",
      );
    return dependencies.execute<AutomationPlatformResult>({
      provider: "twitch",
      effect: "write",
      project: (state) => options.failure(state, undefined),
      ...options,
    });
  };

  const pollEnd = (
    operation: TwitchPollEndOperation,
    signal: AbortSignal | undefined,
    prepare: Prepare | undefined,
    source: ControlSource,
  ) => {
    let plan: TwitchPollEndPlan | undefined,
      details: AutomationPlatformResult | undefined;
    return write(
      operation.type === "poll-end"
        ? (prepare ?? reservation(source))
        : prepare,
      {
        signal,
        matches: helix("polls", "PATCH"),
        execute: (account, request, check) =>
          executeTwitchPollEnd(
            account,
            operation,
            request,
            check,
            (value) => {
              plan = value;
            },
            prepare,
          ),
        failure: (state, error) => pollEndFailure(state, details, error),
        body: (state, value) => {
          if (plan && state.phase === "response" && state.status === 200)
            details = pollEndDetails(value, plan);
        },
      },
    );
  };
  const reward = helix("channel_points/custom_rewards", "PATCH");
  const handlers = {
    "poll-create": (operation, signal, prepare, source) => {
      let accountId: string | undefined,
        details: AutomationPlatformResult | undefined;
      return write(prepare ?? reservation(source), {
        signal,
        matches: helix("polls", "POST"),
        execute: (account, request, check) =>
          executeTwitchPollCreate(
            account,
            operation,
            request,
            check,
            (plan) => {
              accountId = plan.account_id;
            },
            prepare,
          ),
        failure: (state, error) => pollCreateFailure(state, details, error),
        body: (state, value) => {
          if (accountId && state.phase === "response" && state.status === 200)
            details = pollCreateDetails(value, accountId);
        },
      });
    },
    "poll-end": pollEnd,
    "poll-end-active": pollEnd,
    "poll-get-active": (_, signal) =>
      read({
        signal,
        requiredScopes: ["channel:read:polls", "channel:manage:polls"],
        execute: (account, request, check) =>
          executeTwitchActivePoll(account, request, check),
        failure: (_state, error) => activePollFailure(error),
      }),
    "prediction-create": (operation, signal, prepare, source) => {
      let accountId: string | undefined,
        details: AutomationPlatformResult | undefined;
      return write(prepare ?? reservation(source), {
        signal,
        matches: helix("predictions", "POST"),
        execute: (account, request, check) =>
          executeTwitchPredictionCreate(
            account,
            operation,
            request,
            check,
            (plan) => {
              accountId = plan.account_id;
            },
            prepare,
          ),
        failure: (state, error) =>
          predictionCreateFailure(state, details, error),
        body: (state, value) => {
          if (accountId && state.phase === "response" && state.status === 200)
            details = predictionCreateDetails(value, accountId);
        },
      });
    },
    "prediction-get-active": (_, signal) =>
      read({
        signal,
        requiredScopes: [
          "channel:read:predictions",
          "channel:manage:predictions",
        ],
        execute: executeTwitchActivePrediction,
        failure: (_state, error) => activePredictionFailure(error),
      }),
    "prediction-resolve-latest": (operation, signal, prepare) =>
      resolvePrediction(operation, signal, prepare),
    "prediction-end-active": (operation, signal, prepare) =>
      endPrediction(operation, signal, prepare),
    "prediction-end": (operation, signal, prepare, source) =>
      operation.resolution.status === "resolved"
        ? resolvePrediction(
            { ...operation, resolution: operation.resolution },
            signal,
            prepare,
            source,
          )
        : endPrediction(
            { ...operation, resolution: operation.resolution },
            signal,
            prepare,
            source,
          ),
    moderate: (operation, signal, prepare, source) => {
      let target: TwitchBanPlan | undefined;
      let stage: "demotion" | "timeout" = "timeout";
      let timeoutDetail:
        | { createdAt: number; endsAt: number }
        | null
        | undefined;
      const demote = helix("moderation/moderators", "DELETE");
      const ban = helix(
        "moderation/bans",
        operation.action === "unban" || operation.action === "untimeout"
          ? "DELETE"
          : "POST",
      );
      return write(
        operation.userId !== undefined && !operation.restoreModerator
          ? (prepare ?? reservation(source))
          : prepare,
        {
          signal,
          matches: (url, init) =>
            !!(operation.restoreModerator && demote(url, init)) ||
            ban(url, init),
          execute: (account, request, check, dispatch, reset) =>
            executeTwitchBan(
              account,
              operation,
              request,
              check,
              (value) => {
                target = value;
              },
              prepare,
              dependencies.moderatorRestorations
                ? {
                    hooks: dependencies.moderatorRestorations,
                    isCurrent: dependencies.current(check),
                    dispatch,
                    stage: (value) => {
                      stage = value;
                      reset();
                    },
                    changed: dependencies.changed,
                    confirmation: () => timeoutDetail,
                  }
                : undefined,
              (plan) =>
                dependencies.supersede(plan.account_id, plan.target_id, check),
            ),
          failure: (state, error) => {
            if (stage === "demotion")
              throw new TwitchBanError(
                state.phase === "idle" ||
                  (state.phase === "response" &&
                    [400, 401, 403, 404, 409, 422, 429].includes(state.status))
                  ? "failure"
                  : "unknown",
                "The timeout was not confirmed after temporary moderator removal. Check restoration history before trying again.",
              );
            return banFailure(state, target, error);
          },
          body: (state, value) => {
            if (
              stage === "timeout" &&
              target?.restoration?.was_moderator &&
              target.effective_duration !== null &&
              state.phase === "response" &&
              state.status === 200
            )
              timeoutDetail = timeoutConfirmation(
                value,
                target.account_id,
                target.target_id,
                target.effective_duration,
              );
          },
        },
      );
    },
    "role-update": (operation, signal, prepare) =>
      write(prepare, {
        signal,
        matches: helix(
          operation.role === "moderator"
            ? "moderation/moderators"
            : "channels/vips",
          operation.action === "add" ? "POST" : "DELETE",
        ),
        failure: (state, error) => roleFailure(operation, state, error),
        execute: (account, request, check) =>
          executeTwitchRole(
            account,
            operation,
            request,
            check,
            prepare,
            (plan) =>
              dependencies.supersede(plan.account_id, plan.target_id, check),
          ),
      }),
    warn: (operation, signal, prepare) => {
      let target: TwitchWarnPlan | undefined;
      return write(prepare, {
        signal,
        matches: helix("moderation/warnings", "POST"),
        failure: (state, error) => warnFailure(state, target, error),
        execute: (account, request, check) =>
          executeTwitchWarn(
            account,
            operation,
            request,
            check,
            (value) => {
              target = value;
            },
            prepare,
          ),
      });
    },
    "chat-mode": (operation, signal, prepare, source) =>
      write(prepare ?? reservation(source), {
        signal,
        matches: helix("chat/settings", "PATCH"),
        failure: chatModeFailure,
        execute: (account, request, check) =>
          executeTwitchChatMode(account, operation, request, check, prepare),
      }),
    "suspicious-status": (operation, signal, prepare) =>
      write(prepare, {
        signal,
        matches: helix(
          "moderation/suspicious_users",
          operation.status === "none" ? "DELETE" : "POST",
        ),
        failure: suspiciousStatusFailure,
        execute: (account, request, check) =>
          executeTwitchSuspiciousStatus(
            account,
            operation,
            request,
            check,
            prepare,
          ),
      }),
    shoutout: (operation, signal, prepare) =>
      write(prepare, {
        signal,
        matches: helix("chat/shoutouts", "POST"),
        failure: shoutoutFailure,
        execute: (account, request, check) =>
          executeTwitchShoutout(account, operation, request, check, prepare),
      }),
    "shield-mode-get": (operation, signal) =>
      read({
        signal,
        requiredScopes: [
          "moderator:read:shield_mode",
          "moderator:manage:shield_mode",
        ],
        failure: shieldFailure,
        execute: (account, request, check) =>
          executeTwitchShield(account, operation, request, check),
      }),
    "shield-mode-update": (operation, signal, prepare) =>
      write(prepare, {
        signal,
        matches: helix("moderation/shield_mode", "PUT"),
        failure: shieldFailure,
        project: (_, result) => result,
        execute: (account, request, check) =>
          executeTwitchShield(account, operation, request, check, prepare),
      }),
    "branded-content": (operation, signal, prepare) =>
      write(prepare, {
        signal,
        matches: helix("channels", "PATCH"),
        requiredScopes: ["channel:manage:broadcast"],
        expectedReadStatus: 200,
        failure: brandedContentFailure,
        execute: (account, request, check) =>
          executeTwitchBrandedContent(
            account,
            operation,
            request,
            check,
            prepare,
          ),
      }),
    "raid-start": raid,
    "raid-cancel": raid,
    "reward-max-per-stream": rewardLimit,
    "reward-max-per-user-per-stream": rewardLimit,
    "power-up-list": (operation, signal) =>
      read(powerUpRead(operation, signal)),
    "power-up-create": updatePowerUp,
    "power-up-update": updatePowerUp,
    "power-up-enabled": updatePowerUp,
    "power-up-paused": updatePowerUp,
    "reward-enabled": rewardState,
    "reward-paused": rewardState,
    "reward-cost": (operation, signal, prepare) =>
      write(prepare, {
        signal,
        matches: reward,
        failure: rewardCostFailure,
        expectedReadStatus: 200,
        execute: (account, request, check) =>
          executeTwitchRewardCost(account, operation, request, check, prepare),
      }),
    "reward-cooldown": (operation, signal, prepare) =>
      write(prepare, {
        signal,
        matches: reward,
        failure: rewardCooldownFailure,
        expectedReadStatus: 200,
        execute: (account, request, check) =>
          executeTwitchRewardCooldown(
            account,
            operation,
            request,
            check,
            prepare,
          ),
      }),
    "reward-color": (operation, signal, prepare) =>
      write(prepare, {
        signal,
        matches: reward,
        failure: rewardColorFailure,
        execute: (account, request, check) =>
          executeTwitchRewardColor(account, operation, request, check, prepare),
      }),
    "reward-get-info": (operation, signal) =>
      read({
        signal,
        expectedReadStatus: 200,
        requiredScopes: [
          "channel:read:redemptions",
          "channel:manage:redemptions",
        ],
        execute: (account, request, check) =>
          executeTwitchRewardInfo(account, operation.rewardId, request, check),
        failure: (_state, error) => rewardInfoFailure(error),
      }),
    "twitch-videos-get": (operation, signal) =>
      read({
        signal,
        expectedReadStatus: 200,

        execute: (account, request, check) =>
          readTwitchLibrary(account, operation, request, check),
        failure: (_state, error) => twitchLibraryFailure(error),
      }),
    "twitch-followers-get": (operation, signal) =>
      read({
        signal,
        expectedReadStatus: 200,
        requiredScopes: ["moderator:read:followers"],
        execute: (account, request, check) =>
          readTwitchLibrary(account, operation, request, check),
        failure: (_state, error) => twitchLibraryFailure(error),
      }),
    "twitch-blocked-terms-get": (operation, signal) =>
      read({
        signal,
        expectedReadStatus: 200,
        requiredScopes: [
          "moderator:read:blocked_terms",
          "moderator:manage:blocked_terms",
        ],
        execute: (account, request, check) =>
          readTwitchLibrary(account, operation, request, check),
        failure: (_state, error) => twitchLibraryFailure(error),
      }),
    "twitch-ban-status-get": (operation, signal) =>
      read({
        signal,
        expectedReadStatus: 200,
        requiredScopes: ["moderation:read", "moderator:manage:banned_users"],
        execute: (account, request, check) =>
          readTwitchLibrary(account, operation, request, check),
        failure: (_state, error) => twitchLibraryFailure(error),
      }),
    "twitch-channel-get": (operation, signal) =>
      read({
        signal,
        expectedReadStatus: 200,
        execute: (account, request, check) =>
          readTwitchLibrary(account, operation, request, check),
        failure: (_state, error) => twitchLibraryFailure(error),
      }),
    "twitch-chat-settings-get": (operation, signal) =>
      read({
        signal,
        expectedReadStatus: 200,

        execute: (account, request, check) =>
          readTwitchLibrary(account, operation, request, check),
        failure: (_state, error) => twitchLibraryFailure(error),
      }),
    "twitch-automod-decide": (operation, signal, prepare) =>
      write(prepare, twitchDecision(operation, signal, prepare)),
    "twitch-blocked-term-add": (operation, signal, prepare) =>
      write(prepare, twitchDecision(operation, signal, prepare)),
    "twitch-blocked-term-remove": (operation, signal, prepare) =>
      write(prepare, twitchDecision(operation, signal, prepare)),
    "twitch-whisper-send": (operation, signal, prepare) =>
      write(prepare, twitchDecision(operation, signal, prepare)),
    "twitch-category-get": (operation, signal) =>
      read({
        signal,
        expectedReadStatus: 200,
        execute: (account, request, check) =>
          executeTwitchCategoryLookup(account, operation, request, check),
        failure: (_state, error) => categoryLookupFailure(error),
      }),
    "clips-get": (operation, signal) =>
      read({
        signal,
        expectedReadStatus: 200,
        execute: (account, request, check) =>
          executeTwitchClips(account, operation, request, check),
        failure: (_state, error) => clipsFailure(error),
      }),
    "twitch-streams-get": (operation, signal) =>
      read({
        signal,
        expectedReadStatus: 200,
        execute: (account, request, check) =>
          executeTwitchStreams(account, operation, request, check),
        failure: (_state, error) => twitchStreamsFailure(error),
      }),
    "followed-streams-get": (operation, signal) =>
      read({
        signal,
        expectedReadStatus: 200,
        requiredScopes: ["user:read:follows"],
        execute: (account, request, check) =>
          executeTwitchStreams(account, operation, request, check),
        failure: (_state, error) => twitchStreamsFailure(error),
      }),
    "follow-age-get": (operation, signal) =>
      read({
        signal,
        expectedReadStatus: 200,
        requiredScopes: ["moderator:read:followers"],
        execute: (account, request, check) =>
          executeTwitchFollowAge(account, operation, request, check),
        failure: (_state, error) => followAgeFailure(error),
      }),
    "subscriber-count-get": (_, signal) =>
      read({
        signal,
        expectedReadStatus: 200,
        requiredScopes: ["channel:read:subscriptions"],
        execute: executeTwitchSubscriberCount,
        failure: (_state, error) => subscriberCountFailure(error),
      }),
    "latest-follower-get": (_, signal) =>
      read({
        signal,
        expectedReadStatus: 200,
        requiredScopes: ["moderator:read:followers"],
        execute: executeTwitchLatestFollower,
        failure: (_state, error) => latestFollowerFailure(error),
      }),
    "follower-count-get": (_, signal) =>
      read({
        signal,
        expectedReadStatus: 200,
        execute: executeTwitchFollowerCount,
        failure: (_state, error) => followerCountFailure(error),
      }),
    "viewer-count-get": (_, signal) =>
      read({
        signal,
        expectedReadStatus: 200,
        execute: executeTwitchViewerCount,
        failure: (_state, error) => viewerCountFailure(error),
      }),
    "charity-get-active": (_, signal) =>
      read({
        signal,
        expectedReadStatus: 200,
        requiredScopes: ["channel:read:charity"],
        execute: executeTwitchActiveCharity,
        failure: (_state, error) => activeCharityFailure(error),
      }),
  } satisfies Partial<PlatformHandlers["twitch"]>;
  return handlers;

  function resolvePrediction(
    operation: Parameters<typeof executeTwitchPredictionResolve>[1],
    signal?: AbortSignal,
    prepare?: Prepare,
    source?: ControlSource,
  ) {
    let plan: TwitchPredictionResolvePlan | undefined,
      details: AutomationPlatformResult | undefined;
    const latest = operation.type === "prediction-resolve-latest";
    return write(latest ? prepare : (prepare ?? reservation(source)), {
      signal,
      matches: helix("predictions", "PATCH"),
      execute: (account, request, check) =>
        executeTwitchPredictionResolve(
          account,
          operation,
          request,
          check,
          (value) => {
            plan = value;
          },
          prepare,
        ),
      failure: (state, error) =>
        predictionResolveFailure(state, details, error, latest),
      body: (state, value) => {
        if (plan && state.phase === "response" && state.status === 200)
          details = predictionResolveDetails(value, plan);
      },
    });
  }
  function endPrediction(
    operation: Parameters<typeof executeTwitchPredictionEnd>[1],
    signal?: AbortSignal,
    prepare?: Prepare,
    source?: ControlSource,
  ) {
    let plan: TwitchPredictionEndPlan | undefined,
      details: AutomationPlatformResult | undefined;
    return write(
      operation.type === "prediction-end-active"
        ? prepare
        : (prepare ?? reservation(source)),
      {
        signal,
        matches: helix("predictions", "PATCH"),
        execute: (account, request, check) =>
          executeTwitchPredictionEnd(
            account,
            operation,
            request,
            check,
            (value) => {
              plan = value;
            },
            prepare,
          ),
        failure: (state, error) =>
          predictionEndFailure(
            state,
            details,
            error,
            operation.type === "prediction-end-active"
              ? operation.status
              : operation.resolution.status,
          ),
        body: (state, value) => {
          if (plan && state.phase === "response" && state.status === 200)
            details = predictionEndDetails(value, plan);
        },
      },
    );
  }
  function raid(
    operation: Parameters<typeof executeTwitchRaid>[1],
    signal?: AbortSignal,
    prepare?: Prepare,
  ) {
    return write(prepare, {
      signal,
      matches: helix(
        "raids",
        operation.type === "raid-start" ? "POST" : "DELETE",
      ),
      failure: (state, error) => raidFailure(operation, state, error),
      execute: (account, request, check) =>
        executeTwitchRaid(account, operation, request, check, prepare),
    });
  }
  function rewardLimit(
    operation: Parameters<typeof executeTwitchRewardLimit>[1],
    signal?: AbortSignal,
    prepare?: Prepare,
  ) {
    return write(prepare, {
      signal,
      matches: reward,
      expectedReadStatus: 200,
      failure: rewardLimitFailure,
      execute: (account, request, check) =>
        executeTwitchRewardLimit(account, operation, request, check, prepare),
    });
  }
  function updatePowerUp(
    operation: Parameters<typeof powerUpWrite>[0],
    signal?: AbortSignal,
    prepare?: Prepare,
  ) {
    return write(prepare, powerUpWrite(operation, signal, prepare));
  }
  function rewardState(
    operation: Parameters<typeof executeTwitchRewardState>[1],
    signal?: AbortSignal,
    prepare?: Prepare,
  ) {
    return write(prepare, {
      signal,
      matches: reward,
      expectedReadStatus: 200,
      failure: rewardStateFailure,
      execute: (account, request, check) =>
        executeTwitchRewardState(account, operation, request, check, prepare),
    });
  }
}
