import {
  normalizeProviderLogin,
  validProviderUserId,
  validProviderAccountId,
} from "./account-target";
import { TwitchClipsOperationSchema } from "../twitch/twitch-clips-list";
import {
  twitchUserSelectionError,
  TwitchDrawRolesSchema,
} from "../twitch/twitch-users";
import { twitchSubCounterSetError } from "../twitch/twitch-sub-counter";
import {
  twitchGuestStarActionError,
  TwitchGuestStarWriteLayoutSchema,
} from "../twitch/twitch-guest-star";
import { resolveKickUserCount } from "../kick/kick-users";
import { kickBanInputError, kickBanActions } from "../kick/kick-ban";
import {
  KickRewardIdSchema,
  KickRewardSettingsSchema,
  kickRewardOperationError,
} from "../kick/kick-rewards";
import {
  defineCatalog,
  catalogSchema,
  checkCatalog,
  catalogLiteralField,
} from "./automation-catalog-core";
import type { AutomationRuntimeFields } from "./automation-value";
import {
  twitchClipCreateError,
  twitchClipIdsError,
} from "../twitch/twitch-clips";
import {
  TwitchAnnouncementColorSchema,
  twitchPinDurationError,
  twitchChatOptions,
  twitchChatOptionsError,
} from "../twitch/twitch-chat";
import { chatTextError } from "../broadcast/live";
import {
  LocalUserGroupsFilterSchema,
  localUserGroupNameError,
} from "./user-groups";
import { twitchTagError } from "../twitch/twitch-tags";
import { twitchStreamMarkerDescriptionError } from "../twitch/twitch-stream-marker";
import {
  twitchCategoryIdError,
  twitchCategoryLookupError,
  twitchCategoryNameError,
} from "../twitch/twitch-category";
import { twitchStreamSelectionError } from "../twitch/twitch-followed-streams";
import { twitchTitleError } from "../twitch/twitch-title";
import {
  kickTitleError,
  kickCategoryNameError,
  KickCategoryIdSchema,
} from "../kick/kick-channel";
import { powerUpOperations } from "../twitch/twitch-custom-power-ups";
import { RewardStorageSchema } from "../twitch/reward-counters";
import { counterRewardIdSchema } from "../twitch/reward-counter-reset";
import { twitchRewardConfiguredSchema } from "../twitch/twitch-reward-configure";
import { TwitchRewardCreateSettingsSchema } from "../twitch/twitch-reward-management";
import { rewardGroupTargetSchema } from "../twitch/reward-groups";
import {
  twitchRewardUpdateResolutionSchema,
  twitchRewardUpdateError,
} from "../twitch/twitch-reward-update";
import {
  twitchRewardTextResolutionSchema,
  twitchRewardTextError,
} from "../twitch/twitch-reward-text";
import { TwitchRewardRedemptionStatusSchema } from "../twitch/twitch-reward-redemption";
import {
  twitchRewardSecondsSchema,
  twitchRewardCooldownError,
} from "../twitch/twitch-reward-cooldown";
import {
  twitchRewardCostSchema,
  twitchRewardCostError,
  TwitchRewardCostOperatorSchema,
} from "../twitch/twitch-reward-cost";
import { twitchRewardColorSchema } from "../twitch/twitch-reward-color";
import {
  twitchRewardRedeemsSchema,
  twitchRewardRedeemsError,
} from "../twitch/twitch-reward-limits";
import { twitchPredictionWinnerSchema } from "../twitch/twitch-prediction-resolve";
import { TwitchPredictionEndStatusSchema } from "../twitch/twitch-prediction-end";
import { TwitchPollEndStatusSchema } from "../twitch/twitch-poll-end";
import {
  TwitchPollPointsSchema,
  twitchPollPointsError,
} from "../twitch/twitch-poll-create";
import {
  normalizeTwitchUserLogin,
  TwitchSuspiciousStatusSchema,
  twitchChatModeDurationError,
  twitchWarningReasonError,
} from "../twitch/twitch-moderation-command";
import {
  youtubeMetadataError,
  youtubeBroadcastChangeFields,
  youtubeChangesError,
} from "../youtube/youtube-metadata";
import {
  youtubeModerationBroadcastSchema,
  YoutubeModerationIdentitySchema,
} from "../youtube/youtube-moderation";
import * as Schema from "effect/Schema";
import {
  audienceInteractions,
  audienceQuestionError,
  youtubePollError,
  rewardTitleLength,
} from "./audience";
import {
  audienceProviders,
  pollProviders,
} from "../integrations/platform-capabilities";

const requiredText = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(2000),
);
const requiredId = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(512),
);
const positiveCost = Schema.Number.check(
  Schema.isInt(),
  Schema.isGreaterThanOrEqualTo(1),
  Schema.isLessThanOrEqualTo(1000000000),
);
/** Templates are resolved and decoded again immediately before provider execution. */
const operationSchema = (draft: boolean) => {
  const text = draft
    ? Schema.String.check(Schema.isMaxLength(2000))
    : requiredText;
  const id = draft ? Schema.String.check(Schema.isMaxLength(512)) : requiredId;
  const cost = draft ? Schema.Number : positiveCost;
  const description = Schema.String.check(Schema.isMaxLength(5000));
  const youtubeModerationFields = {
    type: Schema.Literal("moderate"),
    provider: Schema.Literal("youtube"),
    broadcast: Schema.optional(youtubeModerationBroadcastSchema(draft)),
    action: Schema.Literals(["ban", "timeout"]),
    duration: Schema.optional(
      Schema.Number.check(
        Schema.isInt(),
        Schema.isGreaterThanOrEqualTo(1),
        Schema.isLessThanOrEqualTo(Number.MAX_SAFE_INTEGER),
      ),
    ),
  };
  const actor = {
    type: Schema.Literal("actor-control"),
    accountId: id,
    actorId: id,
    role: Schema.Literals(["broadcaster", "bot"]),
  };
  const allProviders = Schema.Literals(["twitch", "kick", "youtube"]);
  const inventory = {
    accountId: id,
    cursor: Schema.optional(Schema.String.check(Schema.isMaxLength(2000))),
  };
  const userTarget = <
    P extends "kick" | "twitch",
    T extends "user-info-get" | "raid-start" | "shoutout",
  >(
    provider: P,
    type: T,
  ) => {
    const base = {
      type: Schema.Literal(type),
      provider: Schema.Literal(provider),
    };
    return [
      Schema.Struct({
        ...base,
        userLogin: text,
        userId: Schema.optional(Schema.Never),
      }),
      Schema.Struct({
        ...base,
        userId: text,
        userLogin: Schema.optional(Schema.Never),
      }),
    ] as const;
  };
  const PlatformOperationSchemas = defineCatalog({
    "chat-clear": Schema.Struct({
      type: Schema.Literal("chat-clear"),
      provider: Schema.Literal("twitch"),
    }),
    "tag-set": Schema.Struct({
      type: Schema.Literal("tag-set"),
      provider: Schema.Literal("twitch"),
      tags: Schema.Array(Schema.String.check(Schema.isMaxLength(2000))).check(
        Schema.isMaxLength(10),
      ),
    }),
    "tag-clear": Schema.Struct({
      type: Schema.Literal("tag-clear"),
      provider: Schema.Literal("twitch"),
    }),
    "tag-add": Schema.Struct({
      type: Schema.Literal("tag-add"),
      provider: Schema.Literal("twitch"),
      tag: text,
    }),
    "tag-remove": Schema.Struct({
      type: Schema.Literal("tag-remove"),
      provider: Schema.Literal("twitch"),
      tag: text,
    }),
    "stream-marker-create": Schema.Struct({
      type: Schema.Literal("stream-marker-create"),
      provider: Schema.Literal("twitch"),
      description: Schema.String.check(Schema.isMaxLength(2000)),
    }),
    ...powerUpOperations(draft),
    "reward-counter-get": Schema.Struct({
      provider: Schema.Literal("twitch"),
      type: Schema.Literal("reward-counter-get"),
      storage: Schema.optional(RewardStorageSchema),
      accountId: id,
      rewardId: counterRewardIdSchema(draft),
      userId: Schema.optional(id),
    }),
    "reward-viewers-list": Schema.Struct({
      provider: Schema.Literal("twitch"),
      type: Schema.Literal("reward-viewers-list"),
      storage: Schema.optional(RewardStorageSchema),
      ...inventory,
      rewardId: counterRewardIdSchema(draft),
    }),
    "reward-viewer-reset": Schema.Union([
      Schema.Struct({
        provider: Schema.Literal("twitch"),
        type: Schema.Literal("reward-viewer-reset"),
        storage: Schema.optional(RewardStorageSchema),
        accountId: id,
        userId: id,
        scope: Schema.Literal("reward"),
        rewardId: counterRewardIdSchema(draft),
      }),
      Schema.Struct({
        provider: Schema.Literal("twitch"),
        type: Schema.Literal("reward-viewer-reset"),
        storage: RewardStorageSchema,
        accountId: id,
        userId: id,
        scope: Schema.Literal("all"),
        rewardId: Schema.optional(Schema.Never),
      }),
    ]),
    "reward-counter-reset": Schema.Struct({
      provider: Schema.Literals(["twitch", "kick"]),
      type: Schema.Literal("reward-counter-reset"),
      rewardId: counterRewardIdSchema(draft),
    }),
    "reward-user-counters-reset": Schema.Struct({
      provider: Schema.Literals(["twitch", "kick"]),
      type: Schema.Literal("reward-user-counters-reset"),
      rewardId: counterRewardIdSchema(draft),
    }),
    "reward-configure": Schema.Union([
      Schema.Struct({
        provider: Schema.Literal("twitch"),
        type: Schema.Literal("reward-configure"),
        configured: twitchRewardConfiguredSchema(draft),
        disableUnconfigured: Schema.Boolean,
      }).check(
        Schema.makeFilter(
          (op) =>
            draft ||
            op.disableUnconfigured ||
            op.configured.length > 0 ||
            "Add a configured reward or enable Disable unconfigured rewards.",
        ),
      ),
      Schema.Struct({
        type: Schema.Literal("reward-configure"),
        provider: Schema.Literal("kick"),
        rewardId: id,
        settings: KickRewardSettingsSchema,
      }),
    ]),
    "reward-group-enabled": Schema.Struct({
      type: Schema.Literal("reward-group-enabled"),
      provider: Schema.Literals(["twitch", "kick"]),
      group: rewardGroupTargetSchema(draft),
      state: Schema.Literals(["enabled", "disabled", "toggle"]),
    }),
    "reward-group-paused": Schema.Struct({
      type: Schema.Literal("reward-group-paused"),
      provider: Schema.Literals(["twitch", "kick"]),
      group: rewardGroupTargetSchema(draft),
      state: Schema.Literals(["paused", "unpaused", "toggle"]),
    }),
    "reward-update-details": Schema.Struct({
      type: Schema.Literal("reward-update-details"),
      provider: Schema.Literal("twitch"),
      rewardId: id,
      resolution: twitchRewardUpdateResolutionSchema(draft),
    }),
    "reward-title": Schema.Struct({
      type: Schema.Literal("reward-title"),
      provider: Schema.Literal("twitch"),
      rewardId: id,
      resolution: twitchRewardTextResolutionSchema(draft),
    }),
    "reward-prompt": Schema.Struct({
      type: Schema.Literal("reward-prompt"),
      provider: Schema.Literal("twitch"),
      rewardId: id,
      resolution: twitchRewardTextResolutionSchema(draft),
    }),
    "reward-cooldown": Schema.Struct({
      type: Schema.Literal("reward-cooldown"),
      provider: Schema.Literal("twitch"),
      rewardId: id,
      mode: Schema.Literals(["set", "add"]),
      seconds: twitchRewardSecondsSchema(draft),
    }),
    "reward-cost": Schema.Struct({
      type: Schema.Literal("reward-cost"),
      provider: Schema.Literal("twitch"),
      rewardId: id,
      operator: TwitchRewardCostOperatorSchema,
      cost: twitchRewardCostSchema(draft),
    }),
    "reward-color": Schema.Struct({
      type: Schema.Literal("reward-color"),
      provider: Schema.Literal("twitch"),
      rewardId: id,
      color: twitchRewardColorSchema(draft),
    }),
    "reward-max-per-stream": Schema.Struct({
      type: Schema.Literal("reward-max-per-stream"),
      provider: Schema.Literal("twitch"),
      rewardId: id,
      mode: Schema.Literals(["set", "add"]),
      redeems: twitchRewardRedeemsSchema(draft),
    }),
    "reward-max-per-user-per-stream": Schema.Struct({
      type: Schema.Literal("reward-max-per-user-per-stream"),
      provider: Schema.Literal("twitch"),
      rewardId: id,
      mode: Schema.Literals(["set", "add"]),
      redeems: twitchRewardRedeemsSchema(draft),
    }),
    "reward-enabled": Schema.Struct({
      type: Schema.Literal("reward-enabled"),
      provider: Schema.Literal("twitch"),
      rewardId: id,
      state: Schema.Literals(["enabled", "disabled", "toggle"]),
    }),
    "reward-paused": Schema.Struct({
      type: Schema.Literal("reward-paused"),
      provider: Schema.Literal("twitch"),
      rewardId: id,
      state: Schema.Literals(["paused", "unpaused", "toggle"]),
    }),
    "reward-get-info": Schema.Struct({
      type: Schema.Literal("reward-get-info"),
      provider: Schema.Literals(["twitch", "kick"]),
      rewardId: id,
    }),
    "raid-start": Schema.Union(userTarget("twitch", "raid-start")),
    "raid-cancel": Schema.Struct({
      type: Schema.Literal("raid-cancel"),
      provider: Schema.Literal("twitch"),
    }),
    "suspicious-status": Schema.Struct({
      type: Schema.Literal("suspicious-status"),
      provider: Schema.Literal("twitch"),
      status: TwitchSuspiciousStatusSchema,
      userId: Schema.optional(Schema.String.check(Schema.isMaxLength(100))),
      userLogin: Schema.optional(text),
    }).check(
      Schema.makeFilter(
        (op) =>
          (op.userId === undefined) !== (op.userLogin === undefined) ||
          "Choose either a viewer ID or a Twitch login.",
      ),
    ),
    "role-update": Schema.Struct({
      type: Schema.Literal("role-update"),
      provider: Schema.Literal("twitch"),
      broadcasterId: Schema.optional(
        Schema.String.check(Schema.isPattern(/^[1-9][0-9]{0,99}$/)),
      ),
      role: Schema.Literals(["moderator", "vip"]),
      action: Schema.Literals(["add", "remove"]),
      userId: Schema.optional(Schema.String.check(Schema.isMaxLength(100))),
      userLogin: Schema.optional(text),
    }).check(
      Schema.makeFilter(
        (op) =>
          (op.userId === undefined) !== (op.userLogin === undefined) ||
          "Choose either a viewer ID or a Twitch login.",
      ),
    ),
    warn: Schema.Struct({
      type: Schema.Literal("warn"),
      provider: Schema.Literal("twitch"),
      userLogin: text,
      reason: Schema.String.check(Schema.isMaxLength(2000)),
    }),
    shoutout: Schema.Union(userTarget("twitch", "shoutout")),
    "guest-star-session-create": Schema.Struct({
      type: Schema.Literal("guest-star-session-create"),
      provider: Schema.Literal("twitch"),
    }),
    "guest-star-session-end": Schema.Struct({
      type: Schema.Literal("guest-star-session-end"),
      provider: Schema.Literal("twitch"),
    }),
    "guest-star-invite-send": Schema.Struct({
      type: Schema.Literal("guest-star-invite-send"),
      provider: Schema.Literal("twitch"),
      userLogin: text,
    }),
    "guest-star-invite-delete": Schema.Struct({
      type: Schema.Literal("guest-star-invite-delete"),
      provider: Schema.Literal("twitch"),
      userLogin: text,
    }),
    "guest-star-slot-delete": Schema.Struct({
      type: Schema.Literal("guest-star-slot-delete"),
      provider: Schema.Literal("twitch"),
      userLogin: text,
      slot: Schema.Union([
        Schema.Number,
        Schema.String.check(Schema.isMaxLength(2000)),
      ]),
    }),
    "guest-star-slot-update": Schema.Struct({
      type: Schema.Literal("guest-star-slot-update"),
      provider: Schema.Literal("twitch"),
      sourceSlot: Schema.Union([
        Schema.Number,
        Schema.String.check(Schema.isMaxLength(2000)),
      ]),
      destinationSlot: Schema.optional(
        Schema.Union([
          Schema.Number,
          Schema.String.check(Schema.isMaxLength(2000)),
        ]),
      ),
    }),
    "guest-star-slot-settings-update": Schema.Struct({
      type: Schema.Literal("guest-star-slot-settings-update"),
      provider: Schema.Literal("twitch"),
      slot: Schema.Union([
        Schema.Number,
        Schema.String.check(Schema.isMaxLength(2000)),
      ]),
      isAudioEnabled: Schema.optional(Schema.Boolean),
      isVideoEnabled: Schema.optional(Schema.Boolean),
      isLive: Schema.optional(Schema.Boolean),
      volume: Schema.optional(
        Schema.Union([
          Schema.Number,
          Schema.String.check(Schema.isMaxLength(2000)),
        ]),
      ),
    }),
    "guest-star-settings-update": Schema.Struct({
      type: Schema.Literal("guest-star-settings-update"),
      provider: Schema.Literal("twitch"),
      isModeratorSendLiveEnabled: Schema.optional(Schema.Boolean),
      slotCount: Schema.optional(
        Schema.Union([
          Schema.Number,
          Schema.String.check(Schema.isMaxLength(2000)),
        ]),
      ),
      isBrowserSourceAudioEnabled: Schema.optional(Schema.Boolean),
      groupLayout: Schema.optional(
        draft
          ? Schema.String.check(Schema.isMaxLength(2000))
          : TwitchGuestStarWriteLayoutSchema,
      ),
      regenerateBrowserSources: Schema.optional(Schema.Boolean),
    }),
    "guest-star-settings-get": Schema.Struct({
      type: Schema.Literal("guest-star-settings-get"),
      provider: Schema.Literal("twitch"),
    }),
    "guest-star-session-get": Schema.Struct({
      type: Schema.Literal("guest-star-session-get"),
      provider: Schema.Literal("twitch"),
    }),
    "guest-star-invites-get": Schema.Struct({
      type: Schema.Literal("guest-star-invites-get"),
      provider: Schema.Literal("twitch"),
    }),
    "guest-star-slot-assign": Schema.Struct({
      type: Schema.Literal("guest-star-slot-assign"),
      provider: Schema.Literal("twitch"),
      userLogin: text,
      slot: Schema.Union([
        Schema.Number,
        Schema.String.check(Schema.isMaxLength(2000)),
      ]),
    }),
    "prediction-get-active": Schema.Struct({
      type: Schema.Literal("prediction-get-active"),
      provider: Schema.Literal("twitch"),
    }),
    "user-group-add": Schema.Union([
      Schema.Struct({
        type: Schema.Literal("user-group-add"),
        provider: Schema.Literals(["twitch", "kick"]),
        userLogin: text,
        groupName: text,
      }),
      Schema.Struct({
        type: Schema.Literal("user-group-add"),
        provider: Schema.Literals(["twitch", "kick"]),
        userId: text,
        groupName: text,
      }),
      Schema.Struct({
        type: Schema.Literal("user-group-add"),
        provider: Schema.Literal("youtube"),
        userId: draft ? text : YoutubeModerationIdentitySchema,
        groupName: text,
      }),
    ]),
    "user-group-remove": Schema.Union([
      Schema.Struct({
        type: Schema.Literal("user-group-remove"),
        provider: Schema.Literals(["twitch", "kick"]),
        userLogin: text,
        groupName: text,
      }),
      Schema.Struct({
        type: Schema.Literal("user-group-remove"),
        provider: Schema.Literals(["twitch", "kick"]),
        userId: text,
        groupName: text,
      }),
      Schema.Struct({
        type: Schema.Literal("user-group-remove"),
        provider: Schema.Literal("youtube"),
        userId: draft ? text : YoutubeModerationIdentitySchema,
        groupName: text,
      }),
    ]),
    "user-group-contains": Schema.Union([
      Schema.Struct({
        type: Schema.Literal("user-group-contains"),
        provider: Schema.Literals(["twitch", "kick"]),
        userLogin: text,
        groupName: text,
      }),
      Schema.Struct({
        type: Schema.Literal("user-group-contains"),
        provider: Schema.Literal("youtube"),
        userId: draft ? text : YoutubeModerationIdentitySchema,
        groupName: text,
      }),
    ]),
    "chat-announcement": Schema.Struct({
      type: Schema.Literal("chat-announcement"),
      provider: Schema.Literal("twitch"),
      text,
      color: TwitchAnnouncementColorSchema,
      ...twitchChatOptions,
    }),
    "chat-pin-get": Schema.Struct({
      type: Schema.Literal("chat-pin-get"),
      provider: Schema.Literal("twitch"),
    }),
    "chat-pin": Schema.Struct({
      type: Schema.Literal("chat-pin"),
      provider: Schema.Literal("twitch"),
      messageId: text,
      duration: Schema.optional(
        Schema.Union([Schema.Number, Schema.Null, text]),
      ),
    }),
    "chat-pin-update": Schema.Struct({
      type: Schema.Literal("chat-pin-update"),
      provider: Schema.Literal("twitch"),
      duration: Schema.optional(
        Schema.Union([Schema.Number, Schema.Null, text]),
      ),
    }),
    "chat-pin-remove": Schema.Struct({
      type: Schema.Literal("chat-pin-remove"),
      provider: Schema.Literal("twitch"),
    }),
    "present-user-get": Schema.Struct({
      type: Schema.Literal("present-user-get"),
      provider: Schema.Literal("twitch"),
      userLogin: Schema.optional(text),
      index: Schema.Union([Schema.Number, text]),
      mode: Schema.Literals(["recent", "live"]),
      withinMinutes: Schema.Union([Schema.Number, text]),
    }),
    "random-users-get": Schema.Union([
      Schema.Struct({
        type: Schema.Literal("random-users-get"),
        provider: Schema.Literal("kick"),
        count: Schema.Union([Schema.Number, text]),
        presentOnly: Schema.Boolean,
        withinMinutes: Schema.Number.check(
          Schema.isInt(),
          Schema.isBetween({ minimum: 1, maximum: 1440 }),
        ),
        groups: draft
          ? Schema.Union([
              Schema.Struct({ mode: Schema.Literal("all") }),
              Schema.Struct({
                mode: Schema.Literals(["include", "exclude"]),
                names: Schema.Array(
                  Schema.String.check(Schema.isMaxLength(100)),
                ).check(Schema.isMaxLength(20)),
              }),
            ])
          : LocalUserGroupsFilterSchema,
      }),
      Schema.Struct({
        type: Schema.Literal("random-users-get"),
        provider: Schema.Literal("twitch"),
        count: Schema.Union([Schema.Number, text]),
        presentOnly: Schema.Boolean,
        mode: Schema.Literals(["recent", "live"]),
        withinMinutes: Schema.Union([Schema.Number, text]),
        activeOnly: Schema.optional(Schema.Boolean),
        excludeRoles: Schema.optional(TwitchDrawRolesSchema),
        excludeLogins: Schema.optional(
          Schema.Array(text).check(Schema.isMaxLength(100)),
        ),
        groups: draft
          ? Schema.Union([
              Schema.Struct({ mode: Schema.Literal("all") }),
              Schema.Struct({
                mode: Schema.Literals(["include", "exclude"]),
                names: Schema.Array(
                  Schema.String.check(Schema.isMaxLength(100)),
                ).check(Schema.isMaxLength(20)),
              }),
            ])
          : LocalUserGroupsFilterSchema,
      }),
    ]),
    "broadcaster-info-get": Schema.Union([
      Schema.Struct({
        type: Schema.Literal("broadcaster-info-get"),
        provider: Schema.Literal("twitch"),
      }),
      Schema.Struct({
        type: Schema.Literal("broadcaster-info-get"),
        provider: Schema.Literal("kick"),
      }),
      Schema.Struct({
        type: Schema.Literal("broadcaster-info-get"),
        provider: Schema.Literal("youtube"),
      }),
    ]),
    "user-info-get": Schema.Union([
      ...userTarget("twitch", "user-info-get"),
      ...userTarget("kick", "user-info-get"),
    ]),
    "actor-get": Schema.Struct({
      type: Schema.Literal("actor-get"),
      provider: allProviders,
      role: actor.role,
    }),
    "actor-control": Schema.Union([
      Schema.Struct({
        ...actor,
        provider: Schema.Literals(["twitch", "kick"]),
        action: Schema.Literal("ban"),
        userId: id,
      }),
      Schema.Struct({
        ...actor,
        provider: Schema.Literals(["twitch", "kick"]),
        action: Schema.Literal("timeout"),
        userId: id,
        duration: Schema.Number.check(
          Schema.isInt(),
          Schema.isBetween({ minimum: 1, maximum: 1209600 }),
        ),
      }),
      Schema.Struct({
        ...actor,
        provider: Schema.Literal("youtube"),
        channelId: id,
        action: Schema.Literal("ban"),
        userId: id,
      }),
      Schema.Struct({
        ...actor,
        provider: Schema.Literal("youtube"),
        channelId: id,
        action: Schema.Literal("timeout"),
        userId: id,
        duration: Schema.Number.check(
          Schema.isInt(),
          Schema.isBetween({ minimum: 1, maximum: 1209600 }),
        ),
      }),
      Schema.Struct({
        ...actor,
        provider: Schema.Literals(["twitch", "kick"]),
        action: Schema.Literal("unban"),
        userId: id,
      }),
      Schema.Struct({
        ...actor,
        provider: Schema.Literal("twitch"),
        action: Schema.Literal("whisper"),
        userId: id,
        text,
      }),
      Schema.Struct({
        ...actor,
        provider: Schema.Literal("twitch"),
        action: Schema.Literal("clear-chat"),
      }),
    ]),
    "viewer-resolve": Schema.Union([
      Schema.Struct({
        type: Schema.Literal("viewer-resolve"),
        provider: Schema.Literals(["twitch", "kick"]),
        accountId: id,
        lookup: Schema.Literals(["id", "login"]),
        value: id,
      }),
      Schema.Struct({
        type: Schema.Literal("viewer-resolve"),
        provider: Schema.Literal("youtube"),
        accountId: id,
        lookup: Schema.Literals(["id", "handle", "username"]),
        value: id,
      }),
    ]),
    "twitch-roster-list": Schema.Struct({
      type: Schema.Literal("twitch-roster-list"),
      provider: Schema.Literal("twitch"),
      role: Schema.Literals(["moderator", "vip"]),
      ...inventory,
    }),
    "reward-list": Schema.Struct({
      type: Schema.Literal("reward-list"),
      provider: Schema.Literals(["twitch", "kick"]),
      ...inventory,
    }),
    "youtube-broadcast-update": Schema.Struct({
      type: Schema.Literal("youtube-broadcast-update"),
      provider: Schema.Literal("youtube"),
      accountId: id,
      broadcastId: id,
      ...youtubeBroadcastChangeFields,
    }),
    "youtube-broadcasts-list": Schema.Struct({
      type: Schema.Literal("youtube-broadcasts-list"),
      provider: Schema.Literal("youtube"),
      ...inventory,
    }),
    "team-info-get": Schema.Struct({
      type: Schema.Literal("team-info-get"),
      provider: Schema.Literal("twitch"),
      userId: Schema.optional(text),
      userLogin: Schema.optional(text),
    }).check(
      Schema.makeFilter(
        (op) =>
          op.userId === undefined ||
          op.userLogin === undefined ||
          "Choose one target.",
      ),
    ),
    "follow-age-get": Schema.Struct({
      type: Schema.Literal("follow-age-get"),
      provider: Schema.Literal("twitch"),
      userId: Schema.optional(text),
      userLogin: Schema.optional(text),
    }).check(
      Schema.makeFilter(
        (op) =>
          (op.userId === undefined) !== (op.userLogin === undefined) ||
          "Choose either a viewer ID or a Twitch login.",
      ),
    ),
    "branded-content": Schema.Struct({
      type: Schema.Literal("branded-content"),
      provider: Schema.Literal("twitch"),
      state: Schema.Literals(["enabled", "disabled", "toggle"]),
    }),
    "subscriber-count-get": Schema.Struct({
      type: Schema.Literal("subscriber-count-get"),
      provider: Schema.Literal("twitch"),
    }),
    "latest-follower-get": Schema.Struct({
      type: Schema.Literal("latest-follower-get"),
      provider: Schema.Literal("twitch"),
    }),
    "latest-subscriber-get": Schema.Struct({
      type: Schema.Literal("latest-subscriber-get"),
      provider: Schema.Literal("twitch"),
    }),
    "sub-counter-get": Schema.Struct({
      type: Schema.Literal("sub-counter-get"),
      provider: Schema.Literal("twitch"),
    }),
    "sub-counter-set": Schema.Struct({
      type: Schema.Literal("sub-counter-set"),
      provider: Schema.Literal("twitch"),
      count: Schema.Union([
        Schema.Number,
        Schema.String.check(Schema.isMaxLength(2000)),
      ]),
    }),
    "follower-count-get": Schema.Struct({
      type: Schema.Literal("follower-count-get"),
      provider: Schema.Literal("twitch"),
    }),
    "twitch-streams-get": Schema.Struct({
      type: Schema.Literal("twitch-streams-get"),
      provider: Schema.Literal("twitch"),
      by: Schema.Literals(["user", "game"]),
      query: id,
      language: Schema.String.check(Schema.isMaxLength(512)),
      cursor: Schema.String.check(Schema.isMaxLength(2000)),
    }),
    "twitch-channel-get": Schema.Struct({
      type: Schema.Literal("twitch-channel-get"),
      provider: Schema.Literal("twitch"),
      broadcasterId: id,
    }),
    "followed-streams-get": Schema.Struct({
      type: Schema.Literal("followed-streams-get"),
      provider: Schema.Literal("twitch"),
      cursor: Schema.String.check(Schema.isMaxLength(2000)),
    }),
    "viewer-count-get": Schema.Struct({
      type: Schema.Literal("viewer-count-get"),
      provider: Schema.Literal("twitch"),
    }),
    "charity-get-active": Schema.Struct({
      type: Schema.Literal("charity-get-active"),
      provider: Schema.Literal("twitch"),
    }),
    "poll-get-active": Schema.Struct({
      type: Schema.Literal("poll-get-active"),
      provider: Schema.Literal("twitch"),
    }),
    "shield-mode-get": Schema.Struct({
      type: Schema.Literal("shield-mode-get"),
      provider: Schema.Literal("twitch"),
    }),
    "shield-mode-update": Schema.Struct({
      type: Schema.Literal("shield-mode-update"),
      provider: Schema.Literal("twitch"),
      mode: Schema.Literals(["on", "off", "toggle"]),
    }),
    description: Schema.Struct({
      type: Schema.Literal("description"),
      provider: Schema.Literal("youtube"),
      description,
    }),
    "title-description": Schema.Struct({
      type: Schema.Literal("title-description"),
      provider: Schema.Literal("youtube"),
      text,
      description,
    }),
    "ad-schedule": Schema.Struct({
      type: Schema.Literal("ad-schedule"),
      provider: Schema.Literal("twitch"),
    }),
    "preroll-free-time": Schema.Struct({
      type: Schema.Literal("preroll-free-time"),
      provider: Schema.Literal("twitch"),
    }),
    "ad-snooze": Schema.Struct({
      type: Schema.Literal("ad-snooze"),
      provider: Schema.Literal("twitch"),
    }),
    commercial: Schema.Struct({
      type: Schema.Literal("commercial"),
      provider: Schema.Literal("twitch"),
      duration: Schema.Literals([30, 60, 90, 120, 150, 180]),
    }),
    "poll-create": Schema.Union([
      Schema.Struct({
        type: Schema.Literal("poll-create"),
        provider: Schema.Literal(pollProviders.youtube),
        title: text,
        choices: Schema.Array(text).check(
          Schema.isMinLength(2),
          Schema.isMaxLength(draft ? 5 : 4),
        ),
      }),
      Schema.Struct({
        type: Schema.Literal("poll-create"),
        provider: Schema.Literal(pollProviders.twitch),
        channelPointsPerVote: Schema.optional(
          draft
            ? Schema.Union([
                Schema.Number,
                Schema.String.check(Schema.isMaxLength(100)),
              ])
            : TwitchPollPointsSchema,
        ),
        title: text,
        choices: draft
          ? Schema.Array(text).check(
              Schema.isMinLength(audienceInteractions.polls.minChoices),
              Schema.isMaxLength(audienceInteractions.polls.maxChoices),
            )
          : Schema.Array(text),
        duration: Schema.Number,
      }),
    ]),
    "poll-end": Schema.Union([
      Schema.Struct({
        type: Schema.Literal("poll-end"),
        provider: Schema.Literal(pollProviders.youtube),
        pollId: id,
      }),
      Schema.Struct({
        type: Schema.Literal("poll-end"),
        provider: Schema.Literal(pollProviders.twitch),
        pollId: id,
        status: TwitchPollEndStatusSchema,
      }),
    ]),
    title: Schema.Struct({
      type: Schema.Literal("title"),
      provider: Schema.Literals(["twitch", "youtube", "kick"] as const),
      text,
    }),
    category: Schema.Union([
      Schema.Struct({
        type: Schema.Literal("category"),
        provider: Schema.Literal("youtube"),
        categoryId: id,
        broadcastId: Schema.optional(Schema.Never),
        accountId: Schema.optional(Schema.Never),
      }),
      Schema.Struct({
        type: Schema.Literal("category"),
        provider: Schema.Literal("kick"),
        categoryId: id,
        categoryName: Schema.optional(Schema.Never),
      }),
      Schema.Struct({
        type: Schema.Literal("category"),
        provider: Schema.Literal("kick"),
        categoryName: text,
        categoryId: Schema.optional(Schema.Never),
      }),
      Schema.Struct({
        type: Schema.Literal("category"),
        provider: Schema.Literal("twitch"),
        categoryId: id,
        categoryName: Schema.optional(Schema.Never),
      }),
      Schema.Struct({
        type: Schema.Literal("category"),
        provider: Schema.Literal("twitch"),
        categoryName: text,
        categoryId: Schema.optional(Schema.Never),
      }),
    ]),
    moderate: Schema.Union([
      Schema.Union([
        Schema.Struct({
          ...youtubeModerationFields,
          userId: draft ? id : YoutubeModerationIdentitySchema,
          userLogin: Schema.optional(Schema.Never),
          lookup: Schema.optional(Schema.Never),
        }),
        Schema.Struct({
          ...youtubeModerationFields,
          userId: Schema.optional(Schema.Never),
          userLogin: text,
          lookup: Schema.optional(Schema.Literals(["handle", "username"])),
        }),
      ]).check(
        Schema.makeFilter(
          (op) =>
            op.action !== "timeout" ||
            op.duration !== undefined ||
            "YouTube timeout requires a duration in seconds.",
        ),
      ),
      Schema.Union([
        Schema.Struct({
          type: Schema.Literal("moderate"),
          provider: Schema.Literal("kick"),
          userId: id,
          userLogin: Schema.optional(Schema.Never),
          action: Schema.Literals(kickBanActions),
          duration: Schema.optional(Schema.Number),
          reason: Schema.optional(Schema.String.check(Schema.isMaxLength(500))),
        }),
        Schema.Struct({
          type: Schema.Literal("moderate"),
          provider: Schema.Literal("kick"),
          userLogin: text,
          userId: Schema.optional(Schema.Never),
          action: Schema.Literals(kickBanActions),
          duration: Schema.optional(Schema.Number),
          reason: Schema.optional(Schema.String.check(Schema.isMaxLength(500))),
        }),
      ]),
      Schema.Struct({
        type: Schema.Literal("moderate"),
        provider: Schema.Literal("twitch"),
        broadcasterId: Schema.optional(
          Schema.String.check(Schema.isPattern(/^[1-9][0-9]{0,99}$/)),
        ),
        restoreModerator: Schema.optional(Schema.Boolean),
        userId: Schema.optional(id),
        userLogin: Schema.optional(text),
        action: Schema.Literals(["ban", "timeout", "unban", "untimeout"]),
        duration: Schema.optional(
          Schema.Number.check(
            Schema.isInt(),
            Schema.isGreaterThanOrEqualTo(0),
            Schema.isLessThanOrEqualTo(1209600),
          ),
        ),
        reason: Schema.optional(Schema.String.check(Schema.isMaxLength(500))),
      }).check(
        Schema.makeFilter(
          (op) =>
            (op.userId === undefined) !== (op.userLogin === undefined) ||
            "Choose either a viewer ID or a Twitch login.",
        ),
        Schema.makeFilter(
          (op) =>
            !op.restoreModerator ||
            (op.action === "timeout" &&
              op.duration !== undefined &&
              op.duration > 0) ||
            "Moderator restoration requires a finite Twitch timeout.",
        ),
      ),
    ]),
    "chat-mode": Schema.Struct({
      type: Schema.Literal("chat-mode"),
      provider: Schema.Literals(["twitch"] as const),
      mode: Schema.Literals(["slow", "followers", "subscribers", "emotes"]),
      enabled: Schema.Boolean,
      duration: Schema.optional(
        draft
          ? Schema.Union([
              Schema.Number,
              Schema.String.check(Schema.isMaxLength(100)),
            ])
          : Schema.Number,
      ),
    }),
    "reward-create": Schema.Struct({
      type: Schema.Literal("reward-create"),
      provider: Schema.Literals(audienceProviders.rewards),
      title: text,
      cost,
      prompt: Schema.optional(Schema.String.check(Schema.isMaxLength(200))),
      enabled: Schema.Boolean,
      twitchSettings: Schema.optional(TwitchRewardCreateSettingsSchema),
    }).check(
      Schema.makeFilter(
        (operation) =>
          operation.provider === "twitch" ||
          operation.twitchSettings === undefined ||
          "Additional Twitch settings require Twitch.",
      ),
    ),
    "reward-delete": Schema.Struct({
      type: Schema.Literal("reward-delete"),
      provider: Schema.Literal("twitch"),
      rewardId: id,
    }),
    "reward-duplicate": Schema.Struct({
      type: Schema.Literal("reward-duplicate"),
      provider: Schema.Literal("twitch"),
      rewardId: id,
      title: text,
    }),
    "reward-update": Schema.Struct({
      type: Schema.Literal("reward-update"),
      provider: Schema.Literals(audienceProviders.rewards),
      rewardId: id,
      title: text,
      cost,
      prompt: Schema.optional(Schema.String.check(Schema.isMaxLength(200))),
      enabled: Schema.Boolean,
      paused: Schema.Boolean,
    }),
    "reward-redemption": Schema.Struct({
      type: Schema.Literal("reward-redemption"),
      provider: Schema.Literals(audienceProviders.rewards),
      rewardId: id,
      redemptionId: id,
      status: TwitchRewardRedemptionStatusSchema,
    }),
    "poll-end-active": Schema.Struct({
      type: Schema.Literal("poll-end-active"),
      provider: Schema.Literal("twitch"),
      status: TwitchPollEndStatusSchema,
    }),
    "prediction-create": Schema.Struct({
      type: Schema.Literal("prediction-create"),
      provider: Schema.Literals(audienceProviders.predictions),
      title: text,
      outcomes: draft
        ? Schema.Array(text).check(
            Schema.isMinLength(audienceInteractions.predictions.minChoices),
            Schema.isMaxLength(audienceInteractions.predictions.maxChoices),
          )
        : Schema.Array(text),
      duration: Schema.Number,
    }),
    "prediction-resolve-latest": Schema.Struct({
      type: Schema.Literal("prediction-resolve-latest"),
      provider: Schema.Literal("twitch"),
      winner: twitchPredictionWinnerSchema(draft),
    }),
    "prediction-end-active": Schema.Struct({
      type: Schema.Literal("prediction-end-active"),
      provider: Schema.Literal("twitch"),
      status: TwitchPredictionEndStatusSchema,
    }),
    "prediction-end": Schema.Struct({
      type: Schema.Literal("prediction-end"),
      provider: Schema.Literals(audienceProviders.predictions),
      predictionId: id,
      resolution: Schema.Union([
        Schema.Struct({ status: Schema.Literals(["locked", "canceled"]) }),
        Schema.Struct({
          status: Schema.Literal("resolved"),
          winningOutcomeId: id,
        }),
      ]),
    }),
    "twitch-videos-get": Schema.Struct({
      type: Schema.Literal("twitch-videos-get"),
      provider: Schema.Literal("twitch"),
      userId: id,
      kind: Schema.Literals(["all", "archive", "highlight", "upload"]),
      sort: Schema.Literals(["time", "trending", "views"]),
      period: Schema.Literals(["all", "day", "week", "month"]),
      cursor: Schema.String.check(Schema.isMaxLength(2000)),
    }),
    "twitch-followers-get": Schema.Struct({
      type: Schema.Literal("twitch-followers-get"),
      provider: Schema.Literal("twitch"),
      accountId: id,
      cursor: Schema.String.check(Schema.isMaxLength(2000)),
    }),
    "twitch-blocked-terms-get": Schema.Struct({
      type: Schema.Literal("twitch-blocked-terms-get"),
      provider: Schema.Literal("twitch"),
      accountId: id,
      cursor: Schema.String.check(Schema.isMaxLength(2000)),
    }),
    "twitch-ban-status-get": Schema.Struct({
      type: Schema.Literal("twitch-ban-status-get"),
      provider: Schema.Literal("twitch"),
      accountId: id,
      userId: id,
    }),
    "twitch-chat-settings-get": Schema.Struct({
      type: Schema.Literal("twitch-chat-settings-get"),
      provider: Schema.Literal("twitch"),
      broadcasterId: id,
    }),
    "twitch-automod-decide": Schema.Struct({
      type: Schema.Literal("twitch-automod-decide"),
      provider: Schema.Literal("twitch"),
      accountId: id,
      messageId: id,
      decision: Schema.Literals(["allow", "deny"]),
    }),
    "twitch-blocked-term-add": Schema.Struct({
      type: Schema.Literal("twitch-blocked-term-add"),
      provider: Schema.Literal("twitch"),
      accountId: id,
      text: Schema.String.check(Schema.isMinLength(2), Schema.isMaxLength(500)),
    }),
    "twitch-blocked-term-remove": Schema.Struct({
      type: Schema.Literal("twitch-blocked-term-remove"),
      provider: Schema.Literal("twitch"),
      accountId: id,
      termId: id,
    }),
    "twitch-whisper-send": Schema.Struct({
      type: Schema.Literal("twitch-whisper-send"),
      provider: Schema.Literal("twitch"),
      accountId: id,
      userId: id,
      text: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(500)),
    }),
    "twitch-bot-identity-get": Schema.Struct({
      type: Schema.Literal("twitch-bot-identity-get"),
      provider: Schema.Literal("twitch"),
    }),
    "twitch-category-get": Schema.Struct({
      type: Schema.Literal("twitch-category-get"),
      provider: Schema.Literal("twitch"),
      by: Schema.Literals(["name", "id"]),
      query: text,
    }),
    "clips-get": TwitchClipsOperationSchema,
    "clip-download-urls-get": Schema.Struct({
      type: Schema.Literal("clip-download-urls-get"),
      provider: Schema.Literal("twitch"),
      clipIds: Schema.Array(
        Schema.String.check(Schema.isMaxLength(2000)),
      ).check(Schema.isMaxLength(10)),
    }),
    "clip-create": Schema.Struct({
      type: Schema.Literal("clip-create"),
      provider: Schema.Literals(["twitch"] as const),
      hasDelay: Schema.Boolean,
      title: Schema.optional(Schema.String.check(Schema.isMaxLength(2000))),
      duration: Schema.optional(
        Schema.Union([
          Schema.Number,
          Schema.String.check(Schema.isMaxLength(2000)),
        ]),
      ),
    }),
  });
  return PlatformOperationSchemas;
};
type OperationSchemas = ReturnType<typeof operationSchema>;
function operationIssue(
  operation: OperationSchemas[keyof OperationSchemas]["Type"],
): boolean | string | undefined {
  switch (operation.type) {
    case "sub-counter-set":
      return twitchSubCounterSetError(operation);
    case "reward-counter-get":
    case "reward-viewers-list":
    case "reward-viewer-reset":
      if (
        !operation.accountId.includes("{{") &&
        !validProviderAccountId("twitch", operation.accountId)
      )
        return "Enter the connected Twitch broadcaster ID or a template.";
      if (
        "userId" in operation &&
        operation.userId !== undefined &&
        !operation.userId.includes("{{") &&
        !validProviderUserId("twitch", operation.userId)
      )
        return "Use a stable numeric user ID or template.";
      return undefined;
    case "reward-counter-reset":
    case "reward-user-counters-reset":
      return operation.provider === "kick" &&
        !operation.rewardId.includes("{{") &&
        !Schema.is(KickRewardIdSchema)(operation.rewardId)
        ? "Enter an exact Kick reward ULID or template."
        : undefined;
    case "reward-configure":
    case "reward-get-info":
      return operation.provider === "kick"
        ? kickRewardOperationError({ ...operation, provider: "kick" })
        : undefined;
    case "tag-set":
      return new Set(operation.tags).size !== operation.tags.length
        ? "Remove exact duplicate tags."
        : operation.tags
            .map((tag) =>
              tag.includes("{{") ? undefined : twitchTagError(tag),
            )
            .find(Boolean);
    case "tag-add":
    case "tag-remove":
      return operation.tag.includes("{{")
        ? undefined
        : twitchTagError(operation.tag);
    case "clip-create":
      return twitchClipCreateError(operation);
    case "clip-download-urls-get":
      return twitchClipIdsError(operation.clipIds);
    case "stream-marker-create":
      return operation.description.includes("{{")
        ? undefined
        : twitchStreamMarkerDescriptionError(operation.description);
    case "reward-update-details":
      return twitchRewardUpdateError(operation);
    case "reward-title":
    case "reward-prompt":
      return operation.resolution.mode === "set"
        ? twitchRewardTextError(
            operation.resolution.value,
            operation.type === "reward-title" ? "title" : "prompt",
          )
        : undefined;
    case "reward-cooldown":
      return twitchRewardCooldownError(operation.seconds, operation.mode);
    case "reward-cost":
      return twitchRewardCostError(operation.cost, operation.operator);
    case "reward-max-per-stream":
    case "reward-max-per-user-per-stream":
      return twitchRewardRedeemsError(operation.redeems, operation.mode);
    case "chat-mode":
      return twitchChatModeDurationError(operation);
    case "guest-star-slot-assign":
    case "guest-star-session-create":
    case "guest-star-session-end":
    case "guest-star-invite-send":
    case "guest-star-invite-delete":
    case "guest-star-slot-delete":
    case "guest-star-slot-update":
    case "guest-star-slot-settings-update":
    case "guest-star-settings-update":
      return twitchGuestStarActionError(operation);
    case "user-group-add":
    case "user-group-remove":
    case "user-group-contains":
      if (!operation.groupName.includes("{{")) {
        const error = localUserGroupNameError(operation.groupName);
        if (error) return error;
      }
      if (operation.provider === "youtube")
        return operation.userId.includes("{{") ||
          Schema.is(YoutubeModerationIdentitySchema)(operation.userId)
          ? undefined
          : "Enter an exact YouTube channel ID up to 512 UTF-8 bytes without control characters, or a template.";
      if ("userId" in operation)
        return operation.userId.includes("{{") ||
          validProviderUserId(operation.provider, operation.userId)
          ? undefined
          : "Use a stable numeric user ID or template.";
      return operation.userLogin.includes("{{") ||
        normalizeProviderLogin(operation.provider, operation.userLogin)
        ? undefined
        : operation.provider === "kick"
          ? "Enter an exact Kick login of 1–25 characters, or a template."
          : "Enter a Twitch login (1–25 letters, digits or underscores), or a template.";
    case "chat-announcement":
      return (
        twitchChatOptionsError(operation) ??
        (operation.text.includes("{{")
          ? undefined
          : chatTextError("twitch", operation.text))
      );
    case "chat-pin":
      if (
        !operation.messageId.includes("{{") &&
        (!operation.messageId.length || operation.messageId.length > 512)
      )
        return "Enter a Twitch message ID up to 512 characters.";
      return twitchPinDurationError(operation.duration);
    case "chat-pin-update":
      return twitchPinDurationError(operation.duration);
    case "present-user-get":
      return twitchUserSelectionError(operation);
    case "random-users-get":
      if (operation.provider === "twitch")
        return twitchUserSelectionError(operation);
      if (
        !(
          typeof operation.count === "string" && operation.count.includes("{{")
        ) &&
        !resolveKickUserCount(operation.count)
      )
        return "Enter a whole user count from 1 to 100, or a template.";
      return operation.groups.mode !== "all" &&
        !Schema.is(LocalUserGroupsFilterSchema)(operation.groups)
        ? "Choose 1–20 distinct local groups."
        : undefined;
    case "youtube-broadcast-update":
      return (operation.accountId.includes("{{") ||
        validProviderAccountId("youtube", operation.accountId)) &&
        (operation.broadcastId.includes("{{") ||
          (operation.broadcastId.trim() === operation.broadcastId &&
            Schema.is(YoutubeModerationIdentitySchema)(operation.broadcastId)))
        ? youtubeChangesError(operation, true)
        : "Enter the connected YouTube channel ID and broadcast ID.";
    case "actor-control": {
      const values = [
        operation.accountId,
        operation.actorId,
        ...("userId" in operation ? [operation.userId] : []),
      ];
      if (
        values.some(
          (v) =>
            !v.includes("{{") &&
            (!validProviderAccountId(operation.provider, v) ||
              v.startsWith("$")),
        )
      )
        return "Enter exact account, actor and target IDs.";
      if (
        operation.role === "broadcaster" &&
        !values.some((v) => v.includes("{{")) &&
        operation.actorId !== operation.accountId
      )
        return "Use the broadcaster ID for both fields when acting as broadcaster.";
      if (
        operation.provider === "kick" &&
        operation.action === "timeout" &&
        (operation.duration % 60 !== 0 || operation.duration > 604800)
      )
        return "Kick timeouts use whole minutes. Enter a multiple of 60 seconds up to 604800.";
      if (
        operation.action === "whisper" &&
        !operation.text.includes("{{") &&
        operation.text.length > 500
      )
        return "Twitch whispers support up to 500 characters.";
      return;
    }
    case "viewer-resolve": {
      const { accountId, provider, lookup, value } = operation;
      if (
        !accountId.includes("{{") &&
        (!validProviderAccountId(provider, accountId) || accountId.length > 200)
      )
        return "Enter the connected account ID.";
      if (value.includes("{{")) return;
      if (provider === "youtube")
        return value.trim() === value &&
          Schema.is(YoutubeModerationIdentitySchema)(value) &&
          (lookup !== "id" || (value.length <= 200 && !value.includes(":")))
          ? undefined
          : "Enter an exact YouTube channel ID, handle or legacy username.";
      return lookup === "id"
        ? validProviderUserId(provider, value)
          ? undefined
          : "Enter a stable numeric user ID."
        : normalizeProviderLogin(provider, value)
          ? undefined
          : "Enter an exact provider login.";
    }
    case "reward-list":
    case "youtube-broadcasts-list":
    case "twitch-roster-list":
      if (
        !operation.accountId.includes("{{") &&
        !validProviderAccountId(operation.provider, operation.accountId)
      )
        return "Enter the connected channel ID or a template.";
      return operation.cursor &&
        !operation.cursor.includes("{{") &&
        !Schema.is(Schema.String.check(Schema.isUUID()))(operation.cursor)
        ? "Use a page cursor returned by this operation, or leave it blank."
        : undefined;
    case "user-info-get":
      if (operation.userId !== undefined)
        return operation.userId.includes("{{") ||
          validProviderUserId(operation.provider, operation.userId)
          ? undefined
          : "Use a stable numeric user ID or template.";
      return operation.userLogin.includes("{{") ||
        normalizeProviderLogin(operation.provider, operation.userLogin)
        ? undefined
        : operation.provider === "kick"
          ? "Enter an exact Kick login or a template."
          : "Enter a bare Twitch login or a template.";
    case "team-info-get":
      if (operation.userId === undefined && operation.userLogin === undefined)
        return undefined;
    case "follow-age-get":
    case "suspicious-status":
    case "role-update":
      if (operation.userLogin !== undefined)
        return operation.userLogin.includes("{{") ||
          normalizeTwitchUserLogin(operation.userLogin)
          ? undefined
          : "Enter a Twitch login (1–25 letters, digits or underscores), or a template.";
      return operation.userId?.includes("{{") ||
        /^[1-9][0-9]{0,99}$/.test(operation.userId ?? "")
        ? undefined
        : "Enter a numeric Twitch user ID, or a template.";
    case "moderate":
      if (operation.provider === "kick") return kickBanInputError(operation);
      if (operation.provider === "youtube")
        return (operation.userLogin ?? operation.userId ?? "").includes("{{") ||
          !/\s/.test(operation.userLogin ?? operation.userId ?? "")
          ? undefined
          : "Enter a YouTube channel ID, exact handle or legacy username, or a template.";
      if (operation.provider !== "twitch") return undefined;
      if (operation.action === "timeout" && operation.duration === undefined)
        return "Timeout requires a duration in seconds.";
      return operation.userLogin === undefined ||
        operation.userLogin.includes("{{") ||
        normalizeTwitchUserLogin(operation.userLogin)
        ? undefined
        : "Enter a Twitch login (1–25 letters, digits or underscores), or a template.";
    case "warn":
      if (
        !operation.userLogin.includes("{{") &&
        !normalizeTwitchUserLogin(operation.userLogin)
      )
        return "Enter a Twitch login (1–25 letters, digits or underscores), or a template.";
      return operation.reason.includes("{{")
        ? undefined
        : twitchWarningReasonError(operation.reason);
    case "raid-start":
    case "shoutout":
      if (operation.userId !== undefined)
        return operation.userId.includes("{{") ||
          validProviderUserId("twitch", operation.userId)
          ? undefined
          : "Use a stable numeric user ID or template.";
      return operation.userLogin.includes("{{") ||
        normalizeTwitchUserLogin(operation.userLogin)
        ? undefined
        : "Enter a Twitch login (1–25 letters, digits or underscores), or a template.";
    case "description":
      return youtubeMetadataError({ description: operation.description });
    case "title-description":
      return youtubeMetadataError({
        title: operation.text,
        description: operation.description,
      });
    case "twitch-streams-get":
      return twitchStreamSelectionError(operation, "authoring");
    case "twitch-channel-get":
      return operation.broadcasterId.includes("{{") ||
        /^[1-9]\d{0,63}$/.test(operation.broadcasterId)
        ? undefined
        : "Enter a numeric Twitch broadcaster ID.";
    case "twitch-category-get":
      return operation.query.includes("{{")
        ? undefined
        : twitchCategoryLookupError(operation.by, operation.query);
    case "category":
      if (operation.provider === "kick")
        return operation.categoryName !== undefined
          ? operation.categoryName.includes("{{")
            ? undefined
            : kickCategoryNameError(operation.categoryName)
          : operation.categoryId.includes("{{") ||
              Schema.is(KickCategoryIdSchema)(operation.categoryId)
            ? undefined
            : "Enter a positive safe-integer Kick category ID.";
      if (operation.provider !== "twitch") return undefined;
      return operation.categoryName !== undefined
        ? operation.categoryName.includes("{{")
          ? undefined
          : twitchCategoryNameError(operation.categoryName)
        : operation.categoryId.includes("{{")
          ? undefined
          : twitchCategoryIdError(operation.categoryId);
    case "title":
      if (operation.provider === "kick")
        return operation.text.includes("{{")
          ? undefined
          : kickTitleError(operation.text);
      if (operation.provider === "twitch")
        return operation.text.includes("{{")
          ? undefined
          : twitchTitleError(operation.text);
      return operation.provider === "youtube"
        ? youtubeMetadataError({ title: operation.text })
        : undefined;
    case "reward-create":
    case "reward-duplicate":
    case "reward-update":
      if (operation.provider === "kick")
        return kickRewardOperationError({ ...operation, provider: "kick" });
      return operation.title.length > rewardTitleLength[operation.provider]
        ? `Reward titles must be at most ${rewardTitleLength[operation.provider]} characters.`
        : undefined;
    case "poll-create":
      if (operation.provider === "youtube")
        return youtubePollError(operation.title, operation.choices);
      return (
        twitchPollPointsError(operation.channelPointsPerVote) ??
        audienceQuestionError(
          "polls",
          operation.title,
          operation.choices,
          operation.duration,
        )
      );
    case "prediction-create":
      return audienceQuestionError(
        "predictions",
        operation.title,
        operation.outcomes,
        operation.duration,
      );
    default:
      return undefined;
  }
}
export const AutomationPlatformOperationSchemas = checkCatalog(
  operationSchema(false),
  operationIssue,
);
export const platformOperationProviders = catalogLiteralField(
  AutomationPlatformOperationSchemas,
  "provider",
);
export const AutomationPlatformOperationSchema = catalogSchema(
  AutomationPlatformOperationSchemas,
);
export const AutomationPlatformOperationDraftSchema = catalogSchema(
  operationSchema(true),
);
export type AutomationPlatformOperation = Schema.Schema.Type<
  typeof AutomationPlatformOperationSchema
>;
export type AutomationPlatformResult = {
  -readonly [
    Key in keyof AutomationRuntimeFields
  ]: AutomationRuntimeFields[Key];
};
