import { normalizeProviderLogin, validProviderUserId } from "./account-target";
import * as Schema from "effect/Schema";
import { YoutubeModerationIdentitySchema } from "../youtube/youtube-moderation";
import type { AutomationPlatformOperation } from "./automation-platform";
import { resolveTwitchRewardCooldown } from "../twitch/twitch-reward-cooldown";
import { resolveTwitchRewardCost } from "../twitch/twitch-reward-cost";
import { resolveTwitchRewardColor } from "../twitch/twitch-reward-color";
import { resolveTwitchRewardRedeems } from "../twitch/twitch-reward-limits";
import { resolveTwitchPredictionWinner } from "../twitch/twitch-prediction-resolve";
import { resolveTwitchPinDuration } from "../twitch/twitch-chat";
import {
  normalizeTwitchUserLogin,
  twitchWarningReasonError,
} from "../twitch/twitch-moderation-command";
import { localUserGroupNameError } from "./user-groups";
import { twitchPollPointsError } from "../twitch/twitch-poll-create";
export function login<T extends { userLogin?: string }>(operation: T): T {
  if (operation.userLogin === undefined) return operation;
  const userLogin = normalizeTwitchUserLogin(operation.userLogin);
  if (!userLogin)
    throw new Error(
      "Enter a complete Twitch login (1–25 letters, digits or underscores).",
    );
  return { ...operation, userLogin };
}
export function userGroup<
  T extends
    | { provider: "twitch" | "kick"; userLogin: string; groupName: string }
    | {
        provider: "youtube" | "twitch" | "kick";
        userId: string;
        groupName: string;
      },
>(operation: T): T {
  const error = localUserGroupNameError(operation.groupName);
  if (error) throw new Error(error);
  if (operation.provider === "youtube") {
    Schema.decodeUnknownSync(YoutubeModerationIdentitySchema)(operation.userId);
    return { ...operation, groupName: operation.groupName.trim() };
  }
  if ("userId" in operation) {
    if (!validProviderUserId(operation.provider, operation.userId))
      throw Error("Enter a stable numeric user ID.");
    return { ...operation, groupName: operation.groupName.trim() };
  }
  const userLogin = normalizeProviderLogin(
    operation.provider,
    operation.userLogin,
  );
  if (!userLogin)
    throw new Error("Enter an exact login for the selected provider.");
  return { ...operation, userLogin, groupName: operation.groupName.trim() };
}
export function validateWarning(
  operation: Extract<AutomationPlatformOperation, { type: "warn" }>,
) {
  const error = twitchWarningReasonError(operation.reason);
  if (error) throw new Error(error);
  return login(operation);
}
export function validatePoll(
  operation: Extract<AutomationPlatformOperation, { type: "poll-create" }>,
) {
  if (operation.provider === "twitch") {
    const error = twitchPollPointsError(operation.channelPointsPerVote);
    if (error) throw new Error(error);
  }
  return operation;
}

export {
  resolveTwitchRewardCooldown,
  resolveTwitchRewardCost,
  resolveTwitchRewardColor,
  resolveTwitchRewardRedeems,
  resolveTwitchPredictionWinner,
  resolveTwitchPinDuration,
};
