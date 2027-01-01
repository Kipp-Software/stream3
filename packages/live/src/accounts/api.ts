import {
  isTwitchRewardUpdateOperation,
  isTwitchRewardRedemptionOperation,
  isPreparedPlatformOperation,
  decodeOutput,
} from "@stream3/contracts";

import { observePlatformPreparation } from "../automation/platform-prepared.ts";
import * as Effect from "effect/Effect";

import { effectApiRouter, type RouteHandlers } from "../api-router.ts";
import { commandExecutor } from "../operations.ts";
import { external, workflow, type WorkflowError } from "@stream3/workflows";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import type { ChatFeed } from "../chat/service.ts";
import type { Accounts } from "./service.ts";

export function accountService(
  orm: EffectSQLiteNodeDatabase,
  accounts: () => Accounts,
  chat: ChatFeed,
) {
  const execute = commandExecutor(orm);
  const router = effectApiRouter<WorkflowError>({
    "/api/accounts/youtube/subscribers/status": () =>
      external(() => accounts().youtubeSubscribersStatus()),
    "/api/accounts/youtube/users/status": () =>
      external(() => accounts().youtubeUserHistory()),
    "/api/accounts/youtube/users/forget": (command) =>
      execute(
        command,
        ({ forget }) =>
          external((signal) => accounts().forgetYoutubeUsers(forget, signal)),
        (value) => decodeOutput("/api/accounts/youtube/users/forget", value),
      ).pipe(Effect.map((receipt) => receipt.result)),
    "/api/accounts/twitch/subscriptions/diagnostics": () =>
      external(() => accounts().twitchSubscriptionDiagnostics()),
    "/api/accounts/twitch/users/status": () =>
      external(() => accounts().twitchUserHistory()),
    "/api/accounts/twitch/pyramids/status": () =>
      external((signal) => accounts().twitchPyramidStatus(signal)),
    "/api/accounts/twitch/pyramids/configure": (command) =>
      execute(
        command,
        ({ configure }) =>
          external((signal) =>
            accounts().configureTwitchPyramid(configure, signal),
          ),
        (value) =>
          decodeOutput("/api/accounts/twitch/pyramids/configure", value),
      ).pipe(Effect.map((receipt) => receipt.result)),
    "/api/accounts/twitch/sub-counter/status": () =>
      external((signal) => accounts().twitchSubCounterStatus(signal)),
    "/api/accounts/twitch/notification-metadata/status": () =>
      Effect.sync(() => accounts().twitchNotificationMetadataStatus()),
    "/api/accounts/twitch/sub-counter/configure": (command) =>
      execute(
        command,
        ({ configure }) =>
          external((signal) =>
            accounts().configureTwitchSubCounter(configure, signal),
          ),
        (value) =>
          decodeOutput("/api/accounts/twitch/sub-counter/configure", value),
      ).pipe(Effect.map((receipt) => receipt.result)),
    "/api/accounts/twitch/users/forget": (command) =>
      execute(
        command,
        ({ forget }) =>
          external((signal) => accounts().forgetTwitchUsers(forget, signal)),
        (value) => decodeOutput("/api/accounts/twitch/users/forget", value),
      ).pipe(Effect.map((receipt) => receipt.result)),
    "/api/accounts/kick/users/status": () =>
      external(() => accounts().kickUserHistory()),
    "/api/accounts/kick/users/forget": (command) =>
      execute(
        command,
        ({ forget }) =>
          external((signal) => accounts().forgetKickUsers(forget, signal)),
        (value) => decodeOutput("/api/accounts/kick/users/forget", value),
      ).pipe(Effect.map((receipt) => receipt.result)),
    "/api/accounts/youtube-bot/status": () =>
      Effect.sync(() => accounts().youtubeBotSnapshot()),
    "/api/accounts/kick-bot/status": () =>
      Effect.sync(() => accounts().kickBotSnapshot()),
    "/api/accounts/twitch-bot/status": () =>
      Effect.sync(() => accounts().botSnapshot()),
    "/api/accounts/connect": ({ provider, role }) =>
      external((signal) => accounts().begin(provider, role, signal)),
    "/api/accounts/cancel": ({ provider, role }) =>
      Effect.sync(() => {
        accounts().cancel(provider, role);
        return { ok: true as const };
      }),
    "/api/accounts/disconnect": ({ provider, role, accountId }) =>
      external((signal) =>
        accounts().disconnect(provider, role, accountId, signal),
      ).pipe(Effect.as({ ok: true as const })),
    "/api/accounts/youtube/refresh": () =>
      external((signal) => accounts().refreshYoutube(false, signal)).pipe(
        Effect.as({ ok: true as const }),
      ),
    "/api/accounts/youtube/studio": () =>
      external((signal) => accounts().youtubeStudio(signal)),
    "/api/accounts/youtube/broadcasts/status": () =>
      external(() => accounts().youtubeBroadcastMonitoringStatus()),
    "/api/accounts/youtube/broadcasts/refresh": ({ accountId }) =>
      external((signal) =>
        accounts().refreshYoutubeBroadcastMonitoring(accountId, signal),
      ),
    "/api/accounts/youtube/broadcasts/change": (command) =>
      execute(
        command,
        ({ accountId, change }) =>
          external((signal) =>
            accounts().changeYoutubeBroadcastMonitoring(
              accountId,
              change,
              signal,
            ),
          ),
        (value) =>
          decodeOutput("/api/accounts/youtube/broadcasts/change", value),
      ).pipe(Effect.map((receipt) => receipt.result)),
    "/api/accounts/twitch/moderator-restorations": () =>
      external(() => accounts().moderatorRestorations()),
    "/api/accounts/twitch/moderator-restorations/recover": (command) =>
      execute(
        command,
        ({ recovery }) =>
          external((signal) =>
            accounts().recoverModeratorRestoration(recovery, signal),
          ),
        (value) =>
          decodeOutput(
            "/api/accounts/twitch/moderator-restorations/recover",
            value,
          ),
      ).pipe(Effect.map((receipt) => receipt.result)),
    "/api/accounts/twitch/hype-train-observations/status": () =>
      external(() => accounts().hypeTrainObservationStatus()),
    "/api/accounts/twitch/hype-train-observations/reset": (command) =>
      execute(
        command,
        ({ reset }) =>
          external((signal) =>
            accounts().resetHypeTrainObservations(reset, signal),
          ),
        (value) =>
          decodeOutput(
            "/api/accounts/twitch/hype-train-observations/reset",
            value,
          ),
      ).pipe(Effect.map((receipt) => receipt.result)),
    "/api/accounts/twitch/power-ups": ({ accountId, manageableOnly }) =>
      external((signal) =>
        accounts().powerUps(accountId, manageableOnly, signal),
      ),
    "/api/accounts/reward-counters/list": ({ provider }) =>
      external(() => accounts().rewardCounters(provider)),
    "/api/accounts/reward-counters/save": (command) =>
      execute(
        command,
        ({ save }) =>
          external(async (signal) => ({
            counter: await accounts().saveRewardCounter(save, signal),
          })),
        (value) => decodeOutput("/api/accounts/reward-counters/save", value),
      ).pipe(Effect.map((receipt) => receipt.result)),
    "/api/accounts/reward-counters/forget": (command) =>
      execute(
        command,
        ({ forget }) =>
          external((signal) =>
            accounts().forgetRewardCounter(
              forget.counterId,
              forget.expectedRevision,
              signal,
            ),
          ),
        (value) => decodeOutput("/api/accounts/reward-counters/forget", value),
      ).pipe(Effect.map((receipt) => receipt.result)),
    "/api/accounts/reward-groups/list": ({ provider }) =>
      external(() => accounts().rewardGroups(provider)),
    "/api/accounts/reward-groups/get": ({ groupId }) =>
      external(() => accounts().rewardGroup(groupId)),
    "/api/accounts/reward-groups/save": (command) =>
      execute(
        command,
        ({ save }) =>
          external((signal) => accounts().saveRewardGroup(save, signal)),
        (value) => decodeOutput("/api/accounts/reward-groups/save", value),
      ).pipe(Effect.map((receipt) => receipt.result)),
    "/api/accounts/reward-groups/forget": (command) =>
      execute(
        command,
        ({ groupId, expectedRevision }) =>
          external(() =>
            accounts().forgetRewardGroup(groupId, expectedRevision),
          ),
        (value) => decodeOutput("/api/accounts/reward-groups/forget", value),
      ).pipe(Effect.map((receipt) => receipt.result)),
    "/api/accounts/twitch/reward-baselines/list": () =>
      external(() => accounts().rewardBaselines()),
    "/api/accounts/twitch/reward-baselines/get": ({ baselineId, revision }) =>
      external(() => accounts().rewardBaseline(baselineId, revision)),
    "/api/accounts/twitch/reward-baselines/capture": (command) =>
      execute(
        command,
        ({ capture }) =>
          external((signal) =>
            accounts().captureRewardBaseline(capture, signal),
          ),
        (value) =>
          decodeOutput("/api/accounts/twitch/reward-baselines/capture", value),
      ).pipe(Effect.map((receipt) => receipt.result)),
    "/api/accounts/twitch/reward-baselines/forget": (command) =>
      execute(
        command,
        ({ baselineId, expectedRevision }) =>
          external(() =>
            accounts().forgetRewardBaseline(baselineId, expectedRevision),
          ),
        (value) =>
          decodeOutput("/api/accounts/twitch/reward-baselines/forget", value),
      ).pipe(Effect.map((receipt) => receipt.result)),
    "/api/accounts/twitch/reward-cooldown": ({ rewardId }) =>
      external((signal) => accounts().rewardCooldown(rewardId, signal)),
    "/api/accounts/audience": (query) =>
      external((signal) => accounts().audience(query, signal)),
    "/api/accounts/audience/control": (command) =>
      execute(
        command,
        ({ operation }) =>
          external((signal) =>
            isTwitchRewardRedemptionOperation(operation)
              ? accounts().reservedRewardRedemption(operation, signal)
              : isTwitchRewardUpdateOperation(operation) &&
                  operation.type === "reward-update"
                ? accounts().reservedRewardUpdate(operation, signal)
                : operation.type === "reward-create" &&
                    operation.provider === "twitch"
                  ? accounts().reservedRewardCreate(
                      { ...operation, provider: "twitch" },
                      signal,
                    )
                  : operation.type === "clip-create"
                    ? accounts().reservedClipCreate(operation, signal)
                    : accounts().reservedControl(operation, signal),
          ),
        (value) => decodeOutput("/api/accounts/audience/control", value),
      ).pipe(Effect.map((receipt) => receipt.result)),
    "/api/accounts/live/categories": ({ provider, query, region }) =>
      external((signal) =>
        accounts().liveCategories(provider, query, region, signal),
      ),
    "/api/accounts/live/settings": ({ provider }) =>
      external((signal) => accounts().liveSettings(provider, signal)),
    "/api/accounts/live/status": ({ provider }) =>
      external((signal) => accounts().liveStatus(provider, signal)),
    "/api/accounts/live": (command) =>
      execute(
        command,
        (command) =>
          workflow(
            Effect.gen(function* () {
              const { effect, ...result } = yield* external((signal) =>
                accounts().liveControl(
                  command.provider,
                  command,
                  "target" in command
                    ? chat.message(command.target)
                    : undefined,
                  signal,
                ),
              );
              if (effect) chat.moderate(effect);
              return result;
            }),
          ),
        (value) => decodeOutput("/api/accounts/live", value),
      ).pipe(Effect.map((receipt) => receipt.result)),
  } satisfies RouteHandlers<"accounts">);
  return {
    snapshot: () => accounts()?.snapshot() ?? [],
    setYoutubeBroadcast: (
      target: Parameters<Accounts["setYoutubeBroadcast"]>[0],
    ) => accounts().setYoutubeBroadcast(target),
    automationChat: (
      step: Parameters<Accounts["automationChat"]>[0],
      cancellation?: AbortSignal,
      observation?: Parameters<typeof observePlatformPreparation>[2],
    ) =>
      observePlatformPreparation(
        { ...step, type: "chat" },
        (prepare, signal) => accounts().automationChat(step, signal, prepare),
        observation,
        cancellation,
      ),
    automationControl: (
      operation: Parameters<Accounts["automationControl"]>[0],
      cancellation?: AbortSignal,
      observation?: Parameters<typeof observePlatformPreparation>[2],
    ) =>
      isPreparedPlatformOperation(operation)
        ? observePlatformPreparation(
            operation,
            (prepare, signal) =>
              accounts().automationControl(
                operation,
                signal,
                prepare,
                observation?.originChain,
              ),
            observation,
            cancellation,
          )
        : external((signal) =>
            accounts().automationControl(
              operation,
              cancellation ? AbortSignal.any([signal, cancellation]) : signal,
            ),
          ),
    prepareBroadcast: (
      destination: Parameters<Accounts["prepareBroadcast"]>[0],
      signal: AbortSignal,
    ) => accounts().prepareBroadcast(destination, signal),
    request: router.request,
  };
}
