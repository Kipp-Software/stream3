import { YoutubeBroadcastUpdatePlanSchema } from "../youtube/youtube-metadata";
import { YoutubeChatSendPlanSchema } from "../youtube/youtube-chat";
import { TwitchUserSelectionPlanSchema } from "./twitch-users";
import { KickRandomUsersPlanSchema } from "../kick/kick-users";
import { KickChatSendPlanSchema } from "../kick/kick-chat";
import { TwitchGuestStarMutationPlanSchema } from "./twitch-guest-star";
import { TwitchClipCreatePlanSchema } from "./twitch-clips";
import {
  TwitchChatSendPlanSchema,
  TwitchChatAnnouncementPlanSchema,
  TwitchChatPinPlanSchema,
} from "./twitch-chat";
import { UserGroupPlanSchema } from "../automation/user-groups";
import { TwitchClearChatPlanSchema } from "./twitch-clear-chat";
import { TwitchTagsPlanSchema } from "./twitch-tags";
import { TwitchStreamMarkerPlanSchema } from "./twitch-stream-marker";
import { TwitchCategoryPlanSchema } from "./twitch-category";
import { TwitchTitlePlanSchema } from "./twitch-title";
import { TwitchBrandedContentPlanSchema } from "./twitch-branded-content";
import { RewardViewerResetPlanSchema } from "./reward-counters";
import { RewardCounterResetPlanSchema } from "./reward-counter-reset";
import { TwitchSubCounterSetPlanSchema } from "./twitch-sub-counter";
import { TwitchPowerUpPlanSchema } from "./twitch-custom-power-ups";
import { TwitchRewardConfigurePlanSchema } from "./twitch-reward-configure";
import { RewardGroupPlanSchema } from "./reward-groups";
import { TwitchRewardUpdatePlanSchema } from "./twitch-reward-update";
import { TwitchRewardManagementPlanSchema } from "./twitch-reward-management";
import { TwitchRewardTextPlanSchema } from "./twitch-reward-text";
import { TwitchRewardRedemptionPlanSchema } from "./twitch-reward-redemption";
import { TwitchRewardCooldownPlanSchema } from "./twitch-reward-cooldown";
import { TwitchRewardCostPlanSchema } from "./twitch-reward-cost";
import { TwitchRewardColorPlanSchema } from "./twitch-reward-color";
import { TwitchRewardLimitPlanSchema } from "./twitch-reward-limits";
import { TwitchRewardStatePlanSchema } from "./twitch-reward-state";
import { TwitchRaidPlanSchema } from "./twitch-raids";
import { TwitchPredictionResolvePlanSchema } from "./twitch-prediction-resolve";
import { TwitchPredictionEndPlanSchema } from "./twitch-prediction-end";
import { TwitchPredictionCreatePlanSchema } from "./twitch-prediction-create";
import { TwitchPollEndPlanSchema } from "./twitch-poll-end";
import { TwitchPollCreatePlanSchema } from "./twitch-poll-create";
import { TwitchModeratorRestorationDescriptorSchema } from "./twitch-moderator-restoration";
import * as Schema from "effect/Schema";
import { TwitchShieldModePlanSchema } from "./twitch-shield-mode";
export { normalizeTwitchUserLogin } from "./twitch-login";
const id = Schema.String.check(Schema.isPattern(/^[1-9][0-9]{0,99}$/));
export const TwitchShoutoutPlanSchema = Schema.Struct({
  kind: Schema.Literal("twitch-shoutout"),
  account_id: id,
  target_id: id,
  target_login: Schema.String.check(Schema.isPattern(/^[a-z0-9_]{1,25}$/)),
}).check(
  Schema.makeFilter(
    (plan) =>
      plan.account_id !== plan.target_id ||
      "A shoutout must target another channel.",
  ),
);
export type TwitchShoutoutPlan = typeof TwitchShoutoutPlanSchema.Type;
export const TwitchWarnPlanSchema = Schema.Struct({
  kind: Schema.Literal("twitch-warn"),
  account_id: id,
  target_id: id,
  target_login: Schema.String.check(Schema.isPattern(/^[a-z0-9_]{1,25}$/)),
  target_name: Schema.String.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(100),
    // Public display names must not contain control characters.
    // eslint-disable-next-line no-control-regex
    Schema.isPattern(/^[^\u0000-\u001f\u007f]+$/),
  ),
}).check(
  Schema.makeFilter(
    (plan) =>
      plan.account_id !== plan.target_id ||
      "A warning must target another user.",
  ),
);
export type TwitchWarnPlan = typeof TwitchWarnPlanSchema.Type;
export function twitchWarningReasonError(reason: string): string | undefined {
  return !reason.trim()
    ? "Enter a warning reason."
    : reason.length > 500
      ? "Warning reasons must be 500 characters or fewer."
      : undefined;
}
export function twitchWarnResult(plan: TwitchWarnPlan, success: boolean) {
  return {
    warnedResult: success,
    warnedUser: plan.target_name,
    warnedUserId: plan.target_id,
    warnedUserName: plan.target_login,
    warnedUserType: "twitch" as const,
  };
}
export const twitchWarnResultCapacity = {
  warnedResult: false,
  warnedUser: "\u0000".repeat(100),
  warnedUserId: "\u0000".repeat(100),
  warnedUserName: "\u0000".repeat(25),
  warnedUserType: "twitch",
};
export const twitchWarnExample = {
  warnedResult: true,
  warnedUser: "Viewer",
  warnedUserId: "23456",
  warnedUserName: "viewer",
  warnedUserType: "twitch",
};
const banCommon = {
  restoration: Schema.optional(TwitchModeratorRestorationDescriptorSchema),
  kind: Schema.Literal("twitch-ban"),
  account_id: id,
  target_id: Schema.String.check(Schema.isPattern(/^[1-9][0-9]{0,511}$/)),
  action: Schema.Literals(["ban", "timeout", "unban", "untimeout"]),
  effective_duration: Schema.NullOr(
    Schema.Number.check(
      Schema.isInt(),
      Schema.isGreaterThanOrEqualTo(1),
      Schema.isLessThanOrEqualTo(1209600),
    ),
  ),
};
export const TwitchBanPlanSchema = Schema.Union([
  Schema.Struct({ ...banCommon, target_mode: Schema.Literal("id") }),
  Schema.Struct({
    ...banCommon,
    target_mode: Schema.Literal("login"),
    target_id: id,
    target_login: TwitchWarnPlanSchema.fields.target_login,
    target_name: TwitchWarnPlanSchema.fields.target_name,
  }),
]).check(
  Schema.makeFilter(
    (plan) =>
      (plan.account_id !== plan.target_id &&
        (plan.action === "timeout" || plan.effective_duration === null) &&
        (!plan.restoration ||
          (plan.action === "timeout" && plan.effective_duration !== null))) ||
      "Invalid Twitch moderation target or duration.",
  ),
);
export type TwitchBanPlan = typeof TwitchBanPlanSchema.Type;
type BanShape = {
  action: TwitchBanPlan["action"];
  userId?: string;
  userLogin?: string;
};
export const twitchBanFieldNames = {
  ban: [
    "banResult",
    "bannedUser",
    "bannedUserId",
    "bannedUserName",
    "bannedUserType",
  ],
  timeout: [
    "timeoutResult",
    "timedOutUser",
    "timedOutUserId",
    "timedOutUserName",
    "timedOutUserType",
  ],
  unban: [
    "unbanResult",
    "unbannedUser",
    "unbannedUserId",
    "unbannedUserName",
    "unbannedUserType",
  ],
  untimeout: [
    "unTimedOutResult",
    "unTimedOutUser",
    "unTimedOutUserId",
    "unTimedOutUserName",
    "unTimedOutUserType",
  ],
} as const;
export function twitchBanResult(
  plan: TwitchBanPlan,
  success: boolean,
): Record<string, string | boolean> {
  if (plan.target_mode === "id")
    return { confirmed: success, user_id: plan.target_id };
  const [result, name, id, login, platform] = twitchBanFieldNames[plan.action];
  return {
    [result]: success,
    [name]: plan.target_name,
    [id]: plan.target_id,
    [login]: plan.target_login,
    [platform]: "twitch",
  };
}
export function twitchBanResultCapacity(
  operation: BanShape,
): Record<string, string | boolean> {
  if (operation.userLogin === undefined)
    return { confirmed: false, user_id: "\u0000".repeat(512) };
  const [result, name, id, login, platform] =
    twitchBanFieldNames[operation.action];
  return {
    [result]: false,
    [name]: "\u0000".repeat(100),
    [id]: "\u0000".repeat(100),
    [login]: "\u0000".repeat(25),
    [platform]: "twitch",
  };
}
export function twitchBanExample(
  operation: BanShape,
): Record<string, string | boolean> {
  if (operation.userLogin === undefined)
    return { confirmed: true, user_id: operation.userId ?? "23456" };
  return twitchBanResult(
    {
      kind: "twitch-ban",
      account_id: "12345",
      target_id: "23456",
      target_mode: "login",
      target_login: "viewer",
      target_name: "Viewer",
      action: operation.action,
      effective_duration: null,
    },
    true,
  );
}
const roleCommon = {
  kind: Schema.Literal("twitch-role"),
  account_id: id,
  target_id: id,
  role: Schema.Literals(["moderator", "vip"]),
  action: Schema.Literals(["add", "remove"]),
};
export const TwitchRolePlanSchema = Schema.Union([
  Schema.Struct({ ...roleCommon, target_mode: Schema.Literal("id") }),
  Schema.Struct({
    ...roleCommon,
    target_mode: Schema.Literal("login"),
    target_login: TwitchShoutoutPlanSchema.fields.target_login,
  }),
]).check(
  Schema.makeFilter(
    (plan) =>
      plan.account_id !== plan.target_id ||
      "Role updates must target another user.",
  ),
);
export type TwitchRolePlan = typeof TwitchRolePlanSchema.Type;
export function twitchChatModeDurationError(operation: {
  mode: string;
  duration?: number | string;
}): string | undefined {
  if (operation.duration === undefined) return undefined;
  if (operation.mode !== "slow" && operation.mode !== "followers")
    return "This chat mode does not use a duration.";
  const min = operation.mode === "slow" ? 3 : 0;
  const max = operation.mode === "slow" ? 120 : 129600;
  return typeof operation.duration === "number" &&
    Number.isInteger(operation.duration) &&
    operation.duration >= min &&
    operation.duration <= max
    ? undefined
    : `Enter a whole number from ${min} to ${max} ${operation.mode === "slow" ? "seconds" : "minutes"}.`;
}
export function twitchChatModeEffectiveDuration(operation: {
  mode: string;
  enabled: boolean;
  duration?: number | string;
}): number | null {
  const error = twitchChatModeDurationError(operation);
  if (error) throw new Error(error);
  if (
    !operation.enabled ||
    (operation.mode !== "slow" && operation.mode !== "followers")
  )
    return null;
  return typeof operation.duration === "number"
    ? operation.duration
    : operation.mode === "slow"
      ? 10
      : 0;
}
export const TwitchChatModePlanSchema = Schema.Struct({
  kind: Schema.Literal("twitch-chat-mode"),
  account_id: id,
  mode: Schema.Literals(["slow", "followers", "subscribers", "emotes"]),
  enabled: Schema.Boolean,
  effective_duration: Schema.NullOr(Schema.Number),
}).check(
  Schema.makeFilter((plan) => {
    if (!plan.enabled || (plan.mode !== "slow" && plan.mode !== "followers"))
      return (
        plan.effective_duration === null || "This mode must omit duration."
      );
    return (
      (plan.effective_duration !== null &&
        !twitchChatModeDurationError({
          mode: plan.mode,
          duration: plan.effective_duration,
        })) ||
      "Invalid effective chat mode duration."
    );
  }),
);
export type TwitchChatModePlan = typeof TwitchChatModePlanSchema.Type;
export const TwitchSuspiciousStatusSchema = Schema.Literals([
  "monitored",
  "restricted",
  "none",
]);
const suspiciousCommon = {
  kind: Schema.Literal("twitch-suspicious-status"),
  account_id: id,
  target_id: id,
  status: TwitchSuspiciousStatusSchema,
};
export const TwitchSuspiciousStatusPlanSchema = Schema.Union([
  Schema.Struct({ ...suspiciousCommon, target_mode: Schema.Literal("id") }),
  Schema.Struct({
    ...suspiciousCommon,
    target_mode: Schema.Literal("login"),
    target_login: TwitchShoutoutPlanSchema.fields.target_login,
  }),
]).check(
  Schema.makeFilter(
    (plan) =>
      plan.account_id !== plan.target_id ||
      "Suspicious status must target another user.",
  ),
);
export type TwitchSuspiciousStatusPlan =
  typeof TwitchSuspiciousStatusPlanSchema.Type;
export const PlatformPreparationPlanSchema = Schema.Union([
  TwitchRewardManagementPlanSchema,
  TwitchGuestStarMutationPlanSchema,
  KickChatSendPlanSchema,
  YoutubeChatSendPlanSchema,
  YoutubeBroadcastUpdatePlanSchema,
  KickRandomUsersPlanSchema,
  TwitchUserSelectionPlanSchema,
  TwitchClearChatPlanSchema,
  TwitchTagsPlanSchema,
  TwitchClipCreatePlanSchema,
  TwitchStreamMarkerPlanSchema,
  TwitchCategoryPlanSchema,
  TwitchTitlePlanSchema,
  TwitchBrandedContentPlanSchema,
  TwitchPowerUpPlanSchema,
  TwitchRewardConfigurePlanSchema,
  RewardGroupPlanSchema,
  TwitchRewardUpdatePlanSchema,
  TwitchRewardTextPlanSchema,
  TwitchRewardRedemptionPlanSchema,
  TwitchRewardCooldownPlanSchema,
  TwitchRewardCostPlanSchema,
  TwitchRewardColorPlanSchema,
  TwitchChatSendPlanSchema,
  TwitchChatAnnouncementPlanSchema,
  TwitchChatPinPlanSchema,
  UserGroupPlanSchema,
  RewardCounterResetPlanSchema,
  RewardViewerResetPlanSchema,
  TwitchSubCounterSetPlanSchema,
  TwitchRewardLimitPlanSchema,
  TwitchRewardStatePlanSchema,
  TwitchRaidPlanSchema,
  TwitchPredictionResolvePlanSchema,
  TwitchPredictionEndPlanSchema,
  TwitchPredictionCreatePlanSchema,
  Schema.Struct({
    kind: Schema.Literal("actor-control"),
    provider: Schema.Literals(["twitch", "kick", "youtube"]),
    accountId: Schema.NonEmptyString,
    channelId: Schema.NonEmptyString,
    role: Schema.Literals(["broadcaster", "bot"]),
    actorId: Schema.NonEmptyString,
    action: Schema.Literals([
      "timeout",
      "ban",
      "unban",
      "clear-chat",
      "whisper",
    ]),
    userId: Schema.NullOr(Schema.NonEmptyString),
    duration: Schema.NullOr(Schema.Number),
  }),
  Schema.Struct({
    kind: Schema.Literal("twitch-decision"),
    account_id: Schema.String,
    action: Schema.Literals([
      "twitch-automod-decide",
      "twitch-blocked-term-add",
      "twitch-blocked-term-remove",
      "twitch-whisper-send",
    ]),
    target: Schema.String.check(Schema.isMaxLength(512)),
    decision: Schema.NullOr(Schema.Literals(["allow", "deny"])),
  }),
  TwitchPollEndPlanSchema,
  TwitchPollCreatePlanSchema,
  TwitchShieldModePlanSchema,
  TwitchShoutoutPlanSchema,
  TwitchWarnPlanSchema,
  TwitchBanPlanSchema,
  TwitchRolePlanSchema,
  TwitchChatModePlanSchema,
  TwitchSuspiciousStatusPlanSchema,
]);
export type PlatformPreparationPlan = typeof PlatformPreparationPlanSchema.Type;

/** Automation writes that require both command reservation and durable preparation.
 * Raw control routes retain their separately authorized legacy admission policy. */
