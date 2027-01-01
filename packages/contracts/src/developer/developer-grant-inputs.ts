import { validProviderAccountId } from "../automation/account-target";
import type { developerOperationFields } from "./developer-operation-fields";
import type { DeveloperAccess } from "./developer-types";

type Grant = DeveloperAccess["operations"][number];
type RequiredInputs = {
  [
    Id in Grant["id"]
  ]?: readonly (typeof developerOperationFields)[Id][number][];
};

const powerUpInputs = {
  "platform.power-up-list": ["accountId"],
  "platform.power-up-create": ["accountId"],
  "platform.power-up-update": ["accountId"],
  "platform.power-up-enabled": ["accountId"],
  "platform.power-up-paused": ["accountId"],
  "platform.power-up-group-enabled": ["accountId"],
  "platform.power-up-group-paused": ["accountId"],
  "platform.power-up-counter-reset": ["accountId"],
  "platform.power-up-user-counters-reset": ["accountId"],
} as const satisfies RequiredInputs;

const providerAccountInputs = {
  "platform.reward-counter-get": ["provider", "accountId"],
  "platform.reward-viewers-list": ["provider", "accountId"],
  "platform.reward-viewer-reset": ["provider", "accountId", "scope"],
  "platform.actor-control": [
    "provider",
    "accountId",
    "role",
    "actorId",
    "action",
  ],
  "platform.viewer-resolve": ["provider", "accountId"],
  "platform.twitch-roster-list": ["provider", "accountId"],
  "platform.reward-list": ["provider", "accountId"],
  "platform.youtube-broadcasts-list": ["provider", "accountId"],
  "platform.youtube-broadcast-update": ["provider", "accountId"],
} as const satisfies RequiredInputs;
export const providerAccountOperations = Object.keys(
  providerAccountInputs,
) as (keyof typeof providerAccountInputs)[];
export function validProviderAccountGrant({ id, inputs }: Grant) {
  if (id === "core.delete-message" && inputs?.botId !== undefined) {
    const platform = inputs.platform;
    return (
      (platform === "twitch" ||
        platform === "youtube" ||
        platform === "kick") &&
      typeof inputs.botId === "string" &&
      validProviderAccountId(platform, inputs.botId)
    );
  }
  if (Object.hasOwn(powerUpInputs, id))
    return (
      typeof inputs?.accountId === "string" &&
      validProviderAccountId("twitch", inputs.accountId)
    );
  if (Object.hasOwn(joystickGrants, id))
    return (
      typeof inputs?.channelId === "string" &&
      /^(?:[a-zA-Z0-9_-]{1,120}|\$[a-z][a-z0-9_.-]{0,79})$/u.test(
        inputs.channelId,
      )
    );
  if (!Object.hasOwn(providerAccountInputs, id) && id !== "platform.actor-get")
    return true;
  const provider = inputs?.provider;
  if (id === "platform.actor-get")
    return (
      (provider === "kick" ||
        provider === "youtube" ||
        provider === "twitch") &&
      (inputs?.role === "broadcaster" || inputs?.role === "bot")
    );
  const accountId = inputs?.accountId;
  if (
    (provider !== "twitch" && provider !== "kick" && provider !== "youtube") ||
    typeof accountId !== "string" ||
    !validProviderAccountId(provider, accountId)
  )
    return false;
  switch (id) {
    case "platform.reward-viewer-reset":
      return (
        provider === "twitch" &&
        ((inputs?.scope === "all" && inputs.rewardId === undefined) ||
          inputs?.scope === "reward")
      );
    case "platform.reward-counter-get":
    case "platform.reward-viewers-list":
    case "platform.twitch-roster-list":
      return provider === "twitch";
    case "platform.actor-control":
      return (
        typeof inputs?.actorId === "string" &&
        validProviderAccountId(provider, inputs.actorId) &&
        (inputs.role === "bot" ||
          (inputs.role === "broadcaster" && inputs.actorId === accountId)) &&
        (inputs.action === "ban" ||
          inputs.action === "timeout" ||
          (inputs.action === "unban" && provider !== "youtube") ||
          (provider === "twitch" &&
            (inputs.action === "whisper" || inputs.action === "clear-chat")))
      );
    case "platform.viewer-resolve":
      return true;
    case "platform.reward-list":
      return provider === "twitch" || provider === "kick";
    case "platform.youtube-broadcasts-list":
    case "platform.youtube-broadcast-update":
      return provider === "youtube";
    default:
      return false;
  }
}

// Every grant must scope these operations, including direct SDK access.
// Field names are checked against the same catalog as the operation decoder.
const joystickGrants = {
  "core.joystick-unmute": ["channelId"],
  "core.joystick-goal-amount": ["channelId"],
  "core.joystick-item-counter": ["channelId"],
  "core.joystick-item-viewer-counter": ["channelId"],
  "core.joystick-item-counter-reset": ["channelId"],
  "core.joystick-item-viewers-reset": ["channelId"],
  "core.joystick-item-viewer-reset": ["channelId"],
  "core.joystick-viewer-reset": ["channelId"],
  "core.joystick-identity": ["channelId"],
  "core.joystick-stream": ["channelId"],
  "core.joystick-title": ["channelId"],
  "core.joystick-chat": ["channelId"],
  "core.joystick-whisper": ["channelId"],
  "core.joystick-delete": ["channelId"],
  "core.joystick-mute": ["channelId"],
  "core.joystick-ban": ["channelId"],
  "core.joystick-unban": ["channelId"],
  "core.joystick-moderator": ["channelId"],
  "core.joystick-words": ["channelId"],
  "core.joystick-word": ["channelId"],
  "core.joystick-users": ["channelId"],
  "core.joystick-menu": ["channelId"],
  "core.joystick-menu-state": ["channelId"],
  "core.joystick-item-state": ["channelId"],
  "core.joystick-item-amount": ["channelId"],
  "core.joystick-goal": ["channelId"],
  "core.joystick-goal-state": ["channelId"],
  "core.joystick-goal-reset": ["channelId"],
  "core.joystick-milestone": ["channelId"],
} as const satisfies RequiredInputs;
export const joystickOperations = Object.keys(
  joystickGrants,
) as (keyof typeof joystickGrants)[];
const developerGrantInputs = {
  "platform.actor-get": ["provider", "role"],
  "core-control.step-state": ["actionId", "stepId"],
  "core-control.step-weight": ["actionId", "stepId"],
  "core-control.action-state": ["actionId"],
  "core-control.group-state": ["group"],
  "core-control.command-group-state": ["group"],
  "core-control.command-state": ["actionId", "triggerId"],
  "core-control.timer-state": ["actionId", "triggerId"],
  "core-control.timer-interval": ["actionId", "triggerId"],
  "core-control.trigger-state": ["actionId", "triggerId"],
  "core-control.command-duration": ["actionId", "triggerId"],
  "core-control.command-cooldown": ["actionId", "triggerId"],
  "core-control.command-counter-reset": ["actionId", "triggerId"],

  ...providerAccountInputs,
  ...powerUpInputs,
  ...joystickGrants,
  "core.app-whisper-session": ["appId"],
  "core.app-whisper-code": ["appId"],
  "core.app-sound-play": ["appId", "sound"],
  "core.app-image-open": ["appId", "media"],
  "core.app-image-discord": ["appId", "media"],
  "core.app-image-resize": ["appId", "directory"],
  "core.app-file-list": ["appId", "directory"],
  "core.app-file-processes": ["appId", "directory"],
  "core.app-file-read": ["appId", "directory"],
  "core.app-file-write": ["appId", "directory"],
  "core.collection-batch": ["collection", "mode"],
  "core.collection-query": ["collection"],
  "core.collection-transaction": [
    "collection",
    "appId",
    "namespace",
    "definition",
  ],
  "core.view-query": ["appId", "slot"],
  "core.emote-catalog": ["platform", "accountId", "catalog"],
  "core.audience-stats": ["platform", "accountId"],
  "core.audience-history": ["platform", "accountId"],
  "core.currency-get": ["platform", "accountId", "appId", "currency"],
  "core.currency-spend": ["platform", "accountId", "appId", "currency"],
  "core.broadcast-snapshot": ["platform", "accountId"],
  "core.audience-query": ["platform", "accountId", "source"],
  "core.viewer-batch": [
    "mode",
    "collection",
    "platform",
    "accountId",
    "key",
    "population",
  ],
  "core.viewer-query": ["platform", "accountId", "key", "population"],
  "core.viewer-delete": ["platform", "accountId", "key", "population"],
  "core.delete-message": ["platform", "accountId", "channelId"],
  "points.payout-rules": ["platform", "accountId", "appId", "currency"],
  "points.payout-state": ["platform", "accountId", "appId", "currency", "rule"],
  "points.award-audience": ["definition", "platform", "accountId", "mode"],
  "points.award-cutoff": ["definition", "platform", "mode"],
  "points.payout-job": ["definition", "platform"],
  "points.review-remaining": ["definition", "platform"],
  "points.commit-payout": ["definition", "platform"],
  "points.cancel-payout": ["definition", "platform"],
  "points.selected": ["definition", "platform"],
  "points.rank": ["definition", "platform"],
  "points.cutoff": ["definition", "platform"],
  "points.preview-bulk": ["definition", "platform"],
  "points.update-bulk": ["definition", "platform"],
  "points.receipts": ["definition"],
  "points.reserve": ["definition", "appId"],
  "points.settle": ["definition", "appId"],
} as const satisfies RequiredInputs;

const twitchAccountInputs = {
  ...powerUpInputs,
  "platform.twitch-followers-get": ["accountId"],
  "platform.twitch-blocked-terms-get": ["accountId"],
  "platform.twitch-ban-status-get": ["accountId"],
  "platform.twitch-blocked-term-add": ["accountId"],
  "platform.twitch-blocked-term-remove": ["accountId"],
  "platform.twitch-automod-decide": ["accountId"],
  "platform.twitch-whisper-send": ["accountId"],
} as const satisfies RequiredInputs;
export const twitchAccountOperations = Object.keys(
  twitchAccountInputs,
) as (keyof typeof twitchAccountInputs)[];

// Installed plugins have additional resource and account boundaries. A direct
// SDK grant can, for example, cover every collection when explicitly approved.
export const pluginGrantInputs = {
  ...developerGrantInputs,
  ...twitchAccountInputs,
  "core.community-action": ["appId", "slot"],
  "core.community-timer": ["appId", "slot"],
  "core.community-settings": ["appId"],
  "core.community-request": ["appId", "requestId"],
  "core.collection-get": ["collection"],
  "core.collection-list": ["collection"],
  "core.collection-mutate": ["collection"],
  "core.job-list": ["namespace"],
  "core.job-schedule": ["namespace"],
  "core.job-cancel": ["namespace"],
} as const satisfies RequiredInputs;

export function missingGrantInput(grant: Grant, scope: "developer" | "plugin") {
  const required: RequiredInputs =
    scope === "plugin" ? pluginGrantInputs : developerGrantInputs;
  return required[grant.id]?.find((field) => {
    const value = grant.inputs?.[field];
    return typeof value !== "string" || !value.trim();
  });
}
