import { CustomEventDraftSchema, CustomEventSchema } from "./custom-event";
import { TriggerIdSchema } from "./trigger-id";
import {
  connectorCatalog,
  connectorProvider,
  isConnectorOperation,
} from "./automation-connectors";
import { automationRoots } from "./automation-placement";
export { presencePageLimit } from "./automation-presence";
export const automationHostCatalogLimits = {
  definitions: 512,
  queues: 64,
  deploymentBytes: 16 * 1024 * 1024,
} as const;

import {
  AutomationScalarSchema,
  OwnerControlSubmissionSchema,
  OwnerMessageReferenceSchema,
  type AutomationFieldsSchema,
} from "./automation-fields";
export {
  AutomationScalarSchema,
  AutomationFieldsSchema,
  type OwnerMessageReference,
} from "./automation-fields";
import { developerOperationIds } from "../developer/developer-operation-ids";
import {
  ScriptCapabilitiesSchema,
  ActionArgumentsSchema,
  ScriptArtifactSchema,
  ScriptCallSchema,
  scriptLimits,
} from "./automation-script";
import { AutomationValueScopeFilterSchema } from "./automation-value-trigger";
export * from "./automation-value-trigger";
import {
  elgatoActionCatalog,
  ElgatoOperationDraftSchema,
  ElgatoOperationSchema,
} from "./automation-elgato";
import {
  CoreControlOperationSchema,
  CoreControlOperationDraftSchema,
} from "./automation-core-controls";
import {
  AutomationCoreDesktopOperationSchema,
  AutomationCoreDesktopOperationDraftSchema,
} from "./automation-core-desktop";
import { validCronExpression, validCronTimezone } from "./automation-cron";
import {
  AutomationCoreOperationSchema,
  AutomationCoreOperationDraftSchema,
} from "./automation-core";
import { automationPointsOperationSchema } from "./automation-points";
import {
  twitchPresenceEvent,
  twitchPresenceFilterSchema,
} from "../twitch/twitch-presence";
import {
  youtubePresenceEvent,
  youtubePresenceFilterSchema,
} from "../youtube/youtube-presence";
import {
  StepBindingsSchema,
  validateBindings,
  AutomationReferenceError,
} from "./automation-bindings";
export { AutomationReferenceError };
import {
  defineCatalog,
  catalogSchema,
  catalogInputs,
  catalogProperty,
} from "./automation-catalog-core";
import { TwitchGuestStarTriggerFilterSchema } from "../twitch/twitch-guest-star-events";
import {
  AutomationSourceRangeSchema,
  getSourceRangeDescriptor,
} from "./automation-source-range";
import { twitchCheerRaidFilterSchema } from "../twitch/twitch-cheer-raid-events";
import {
  twitchStreamUpdateFilterSchema,
  twitchViewerCountFilterSchema,
  twitchViewerCountEvent,
} from "../twitch/twitch-channel-lifecycle-events";
import { twitchHypeTrainFilterSchema } from "../twitch/twitch-hype-train-events";
import {
  twitchNotificationFilterSchema,
  twitchNotificationCriteriaKind,
} from "../twitch/twitch-notification-events";
import {
  twitchChatStepError,
  twitchChatOptions,
  twitchChatOptionsError,
} from "../twitch/twitch-chat";
import {
  youtubeChatStepError,
  youtubeChatOptions,
  youtubeChatOptionsError,
} from "../youtube/youtube-chat";
import { ObsConnectionIdSchema } from "../obs/obs-connections";
import { obsLifecycleTextLimit } from "../obs/obs-lifecycle-events";
import { obsMediaActions } from "../obs/obs-production";
import { ObsProtocolEventNameSchema } from "../obs/obs-protocol-events";
import { twitchCharityTriggerFilterSchema } from "../twitch/twitch-charity-donation";
import {
  youtubeTimeoutFilterSchema,
  youtubeUserTimedOutEvent,
} from "../youtube/youtube-moderation-events";
import { TwitchPowerUpTriggerFilterSchema } from "../twitch/twitch-powerup-events";
import { twitchRewardTriggerFilterSchema } from "../twitch/twitch-reward-events";
import { KickChannelUpdateFilterSchema } from "../kick/kick-channel-update";
import {
  kickPresenceEvent,
  kickPresenceFilterSchema,
} from "../kick/kick-presence";
import { AutomationPreparedPlanSchema } from "./automation-first-words";
import {
  kickViewerCountEvent,
  KickViewerCountRangeSchema,
} from "../kick/kick-viewer-count";
import { AutomationMutationProgressSchema } from "./automation-obs-visibility";
import { isKickModerationEvent } from "../kick/kick-moderation";
import {
  kickChatOptions,
  kickChatOptionsError,
  kickChatError,
} from "../kick/kick-chat";
import {
  AutomationObsRequestSchema,
  AutomationObsRequestDraftSchema,
} from "./automation-obs-request";
import { AlertProjectionSchema } from "../media/alerts";
import { isTwitchOperationalEvent } from "../twitch/twitch-operational";
export * from "./automation-state";
import { AutomationSignalSchema } from "./automation-signals";
import {
  AutomationValueSchema,
  CompanionOriginSchema,
  AutomationValueError,
  AutomationRuntimeTextSchema,
  joinAutomationRuntimeText,
  AutomationRuntimeFieldsSchema,
  isAutomationScalar,
  type AutomationValue,
  type AutomationRuntimeFields,
} from "./automation-value";
export * from "./automation-value";
import { AutomationObsReadSchema } from "./automation-obs-read";
export * from "./automation-obs-read";
export * from "./automation-structure";
import { AutomationCalculationSchema } from "./automation-logic";
export * from "./automation-logic";
import { MidiOutputSchema } from "./midi";
import * as Schema from "effect/Schema";
import {
  AutomationRemoteOperationSchemas,
  AutomationRemoteOperationDraftSchemas,
  unreachable,
} from "./commands";
import { ProviderSchema } from "../broadcast/live";
import {
  AutomationPlatformOperationSchema,
  AutomationPlatformOperationDraftSchema,
} from "./automation-platform";
import {
  AutomationHttpRequestSchema,
  AutomationHttpRequestDraftSchema,
} from "./automation-http";
export * from "./automation-http";

import {
  automationObsExtraSchemas,
  AutomationAudioSchema,
} from "./automation-media";
export * from "./automation-media";
import { AutomationQuoteOperationSchema } from "./automation-data";
export * from "./automation-data";
const string = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const name = string(100).check(Schema.isMinLength(1));
const boundedInteger = (min: number, max: number) =>
  Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: min, maximum: max }),
  );
const list = <S extends Schema.Top>(schema: S, max: number) =>
  Schema.mutable(Schema.Array(schema)).check(Schema.isMaxLength(max));
function automationSchemas(draft: boolean, packaged = false) {
  // Only packaged actions may refer to a setting. The manifest validates the
  // binding and Studio resolves it before preview or activation.
  const obsTarget = Schema.optional(
    packaged
      ? Schema.Union([
          ObsConnectionIdSchema,
          Schema.String.check(Schema.isPattern(/^\$[a-z][a-z0-9_.-]{0,79}$/u)),
        ])
      : ObsConnectionIdSchema,
  );
  const name = draft ? string(100) : string(100).check(Schema.isMinLength(1));
  const integer = draft
    ? (_min: number, max: number) =>
        Schema.Number.check(
          Schema.isFinite(),
          Schema.isBetween({ minimum: -max, maximum: max }),
        )
    : boundedInteger;
  const AutomationConditionSchema = Schema.Struct({
    field: name,
    operator: Schema.Literals([
      "equals",
      "not-equals",
      "contains",
      "greater",
      "less",
      "exists",
      "not-exists",
      "greater-or-equal",
      "less-or-equal",
      "starts-with",
      "ends-with",
    ]),
    value: AutomationScalarSchema,
  }).check(
    Schema.makeFilter((condition) => {
      if (draft) return true;
      const kind = [
        "greater",
        "less",
        "greater-or-equal",
        "less-or-equal",
      ].includes(condition.operator)
        ? "number"
        : ["contains", "starts-with", "ends-with"].includes(condition.operator)
          ? "string"
          : undefined;
      return (
        !kind ||
        typeof condition.value === kind || {
          path: ["value"],
          issue: `${condition.operator} requires a ${kind} operand`,
        }
      );
    }),
  );
  const automationTriggerCatalog = defineCatalog({
    cron: {
      label: "Cron schedule",
      input: Schema.Struct({
        type: Schema.Literal("cron"),
        triggerId: Schema.optional(TriggerIdSchema),
        enabled: Schema.optional(Schema.Boolean),
        missed: Schema.optional(
          Schema.Literals(["skip", "catch-up", "coalesce"]),
        ),
        first: Schema.optional(Schema.Literals(["wait", "match"])),
        liveOnly: Schema.optional(Schema.Boolean),
        expression: string(200).check(
          Schema.makeFilter((v) => draft || validCronExpression(v)),
        ),
        timezone: string(100).check(
          Schema.makeFilter((v) => draft || validCronTimezone(v)),
        ),
      }),
      inputKind: "timer",
      create: () =>
        ({ type: "cron", expression: "0 * * * *", timezone: "UTC" }) as const,
    },
    manual: {
      label: "Manual",
      input: Schema.Struct({
        type: Schema.Literal("manual"),
        triggerId: Schema.optional(TriggerIdSchema),
        enabled: Schema.optional(Schema.Boolean),
        test: Schema.optional(Schema.Boolean),
      }),
      inputKind: "manual",
      create: () => ({ type: "manual" }) as const,
    },
    obs: {
      label: "Production event",
      input: Schema.Struct({
        type: Schema.Literal("obs"),
        connectionId: obsTarget,
        triggerId: Schema.optional(TriggerIdSchema),
        enabled: Schema.optional(Schema.Boolean),
        event: Schema.Literals([
          "connected",
          "disconnected",
          "scene",
          "stream-started",
          "stream-stopped",
          "record-started",
          "record-stopped",
        ]),
        scene: Schema.optional(string(obsLifecycleTextLimit)),
      }),
      inputKind: "event",
      create: () => ({ type: "obs", event: "scene", scene: "" }) as const,
    },
    value: {
      label: "Value changed",
      input: Schema.Struct({
        type: Schema.Literal("value"),
        triggerId: Schema.optional(TriggerIdSchema),
        enabled: Schema.optional(Schema.Boolean),
        scope: AutomationValueScopeFilterSchema,
        key: string(100),
        match: Schema.Union([
          Schema.Struct({
            type: Schema.Literals(["changed", "created", "updated", "deleted"]),
          }),
          Schema.Struct({
            type: Schema.Literal("crosses"),
            direction: Schema.Literals(["above", "below"]),
            threshold: Schema.Number.check(Schema.isFinite()),
          }),
        ]),
      }),
      inputKind: "event",
      create: () =>
        ({
          type: "value",
          scope: { type: "global", persistence: "either" },
          key: "",
          match: { type: "changed" },
        }) as const,
    },
    event: {
      label: "Event",
      input: Schema.Struct({
        type: Schema.Literal("event"),
        triggerId: Schema.optional(TriggerIdSchema),
        enabled: Schema.optional(Schema.Boolean),
        event: string(120).check(Schema.isMinLength(1)),
        source: string(100),
        customEvent: Schema.optional(
          draft ? CustomEventDraftSchema : CustomEventSchema,
        ),
        obsEventName: Schema.optional(ObsProtocolEventNameSchema),
        obsConnectionId: obsTarget,
        accountId: Schema.optional(string(100).check(Schema.isMinLength(1))),
        denyUsers: Schema.optional(list(name, 100)),
        twitchGuestStar: Schema.optional(TwitchGuestStarTriggerFilterSchema),
        sourceRange: Schema.optional(AutomationSourceRangeSchema),
        viewerCountRange: Schema.optional(KickViewerCountRangeSchema),
        kickChannelUpdate: Schema.optional(KickChannelUpdateFilterSchema),
        kickPresence: Schema.optional(kickPresenceFilterSchema(draft)),
        twitchPresence: Schema.optional(twitchPresenceFilterSchema(draft)),
        youtubePresence: Schema.optional(youtubePresenceFilterSchema(draft)),
        twitchNotification: Schema.optional(
          twitchNotificationFilterSchema(draft),
        ),
        twitchHypeTrain: Schema.optional(twitchHypeTrainFilterSchema(draft)),
        twitchCheerRaid: Schema.optional(twitchCheerRaidFilterSchema(draft)),
        twitchStreamUpdate: Schema.optional(
          twitchStreamUpdateFilterSchema(draft),
        ),
        twitchViewerCount: Schema.optional(
          twitchViewerCountFilterSchema(draft),
        ),
        twitchCharity: Schema.optional(twitchCharityTriggerFilterSchema(draft)),
        youtubeTimeout: Schema.optional(youtubeTimeoutFilterSchema(draft)),
        twitchPowerUp: Schema.optional(TwitchPowerUpTriggerFilterSchema),
        twitchReward: Schema.optional(twitchRewardTriggerFilterSchema(draft)),
        kickGiftKind: Schema.optional(Schema.Literals(["single", "mass"])),
      }).check(
        Schema.makeFilter(
          (t) =>
            !t.customEvent ||
            (t.source === "core" && t.event === "custom") ||
            "Only a local custom event may declare listener fields.",
        ),
        Schema.makeFilter(
          (t) =>
            t.obsConnectionId === undefined ||
            t.source === "obs" ||
            "Only production events can target an OBS Studio connection.",
        ),
        Schema.makeFilter(
          (t) =>
            t.event !== "obs.protocol" ||
            (t.source === "obs" && t.obsEventName !== undefined),
          { message: "Select a production protocol event name." },
        ),
        Schema.makeFilter(
          (t) =>
            t.obsEventName === undefined ||
            (t.source === "obs" && t.event === "obs.protocol"),
          {
            message:
              "Production event names require the production protocol event trigger.",
          },
        ),
        Schema.makeFilter(
          (t) =>
            !t.twitchGuestStar ||
            (t.source === "twitch" &&
              t.event === "channel.guest_star_guest.update"),
          {
            message:
              "Guest state criteria require Twitch Guest Star guest updates.",
          },
        ),
        Schema.makeFilter(
          (trigger) =>
            !trigger.sourceRange ||
            getSourceRangeDescriptor(trigger) !== undefined,
          {
            message:
              "Source priority requires a supported numeric range event.",
          },
        ),
        Schema.makeFilter(
          (t) =>
            !t.twitchCheerRaid ||
            (t.source === "twitch" && t.event === t.twitchCheerRaid.kind),
          { message: "Cheer and Raid criteria must match the Twitch event." },
        ),
        Schema.makeFilter(
          (t) =>
            !t.twitchStreamUpdate ||
            (t.source === "twitch" && t.event === "channel_update"),
          { message: "Stream update criteria require Twitch channel updates." },
        ),
        Schema.makeFilter(
          (t) =>
            !t.twitchViewerCount ||
            (t.source === "twitch" && t.event === twitchViewerCountEvent),
          { message: "Viewer criteria require Twitch viewer updates." },
        ),
        Schema.makeFilter(
          (trigger) =>
            !trigger.twitchHypeTrain ||
            (trigger.source === "twitch" &&
              trigger.event === "hype_train_progress"),
          { message: "Hype Train criteria require Twitch progress." },
        ),
        Schema.makeFilter(
          (trigger) =>
            !trigger.twitchNotification ||
            (trigger.source === "twitch" &&
              twitchNotificationCriteriaKind(trigger.event) ===
                trigger.twitchNotification.kind),
          {
            message:
              "Notification criteria must match the selected Twitch notification.",
          },
        ),
        Schema.makeFilter(
          (trigger) =>
            !trigger.twitchCharity ||
            (trigger.source === "twitch" && trigger.event === "charity"),
          { message: "Donation ranges require a Twitch charity event." },
        ),
        Schema.makeFilter(
          (trigger) =>
            !trigger.youtubeTimeout ||
            (trigger.source === "youtube" &&
              trigger.event === youtubeUserTimedOutEvent),
          {
            message:
              "Timeout duration criteria require a YouTube User Timed Out event.",
          },
        ),
        Schema.makeFilter(
          (trigger) =>
            !trigger.twitchPowerUp ||
            (trigger.source === "twitch" && trigger.event === "power_up"),
          { message: "Power-up filters require a Twitch power-up event." },
        ),
        Schema.makeFilter(
          (trigger) =>
            !trigger.twitchReward ||
            (trigger.source === "twitch" && trigger.event === "reward"),
          { message: "Reward filters require a Twitch reward event." },
        ),
        Schema.makeFilter(
          (trigger) =>
            !trigger.kickChannelUpdate ||
            (trigger.source === "kick" && trigger.event === "channel_update"),
          {
            message:
              "Channel update filters are supported only for Kick channel updates.",
          },
        ),
        Schema.makeFilter(
          (trigger) =>
            !trigger.twitchPresence ||
            ((trigger.source === "twitch" || trigger.source === "") &&
              trigger.event === twitchPresenceEvent),
          { message: "Presence criteria require Twitch present viewers." },
        ),
        Schema.makeFilter(
          (trigger) =>
            !trigger.kickPresence ||
            ((trigger.source === "kick" || trigger.source === "") &&
              trigger.event === kickPresenceEvent),
          { message: "Presence criteria require Kick present viewers." },
        ),
        Schema.makeFilter(
          (trigger) =>
            !trigger.youtubePresence ||
            ((trigger.source === "youtube" || trigger.source === "") &&
              trigger.event === youtubePresenceEvent),
          { message: "Presence criteria require YouTube present viewers." },
        ),
        Schema.makeFilter(
          (trigger) =>
            !trigger.viewerCountRange ||
            (trigger.source === "kick" &&
              trigger.event === kickViewerCountEvent),
          {
            message:
              "Viewer count ranges are supported only for Kick viewer count updates.",
          },
        ),
        Schema.makeFilter(
          (trigger) =>
            !trigger.kickGiftKind ||
            (trigger.source === "kick" && trigger.event === "gift"),
          { message: "Gift kind is supported only for Kick gift events." },
        ),
        Schema.makeFilter(
          (trigger) =>
            !trigger.accountId ||
            (trigger.source === "twitch" &&
              (isTwitchOperationalEvent(trigger.event) ||
                trigger.event === twitchViewerCountEvent)) ||
            (trigger.source === "kick" &&
              (isKickModerationEvent(trigger.event) ||
                trigger.event === kickViewerCountEvent)),
          {
            message:
              "An account filter is supported only for supported Twitch or Kick account events.",
          },
        ),
      ),
      inputKind: "event",
      create: () => ({ type: "event", event: "tip", source: "" }) as const,
    },
    chat: {
      label: "Chat command",
      input: Schema.Struct({
        type: Schema.Literal("chat"),
        triggerId: Schema.optional(TriggerIdSchema),
        enabled: Schema.optional(Schema.Boolean),
        provider: ProviderSchema,
        cooldownSeconds: Schema.optional(integer(0, 86400)),
        userCooldownSeconds: Schema.optional(integer(0, 86400)),
        commands: list(name, 10),
        commandBindings: Schema.optional(list(Schema.NullOr(name), 10)),
        mode: Schema.optional(
          Schema.Literals(["command", "exact", "contains", "any", "first"]),
        ),
        firstWordsUser: Schema.optional(
          Schema.Struct({
            kind: Schema.Literals(["name", "id"]),
            value: draft
              ? string(200)
              : string(200).check(Schema.isMinLength(1)),
          }).check(
            Schema.makeFilter(
              (filter) =>
                draft ||
                ((filter.kind !== "name" || filter.value.length <= 100) &&
                  !/[\s\p{Cc}]/u.test(filter.value)),
              {
                message:
                  "Enter one complete username (up to 100 characters) or user ID (up to 200), without spaces or control characters.",
              },
            ),
          ),
        ),
        firstWordsPolicy: Schema.optional(
          Schema.Literals(["session", "until-reset"]),
        ),
        allowUsers: Schema.optional(list(name, 100)),
        denyUsers: Schema.optional(list(name, 100)),
        arguments: Schema.optional(
          list(
            Schema.Struct({
              name,
              type: Schema.Literals(["string", "number", "boolean"]),
              required: Schema.Boolean,
            }),
            8,
          ),
        ),
        permission: Schema.Literals([
          "everyone",
          "subscriber",
          "moderator",
          "broadcaster",
        ]),
      }).check(
        Schema.makeFilter(
          (trigger) =>
            trigger.firstWordsPolicy === undefined || trigger.mode === "first",
          {
            message:
              "First Words policy is available only for First viewer message triggers.",
          },
        ),
        Schema.makeFilter(
          (trigger) =>
            draft ||
            !trigger.firstWordsUser ||
            (trigger.mode === "first" &&
              (trigger.firstWordsUser.kind !== "name" ||
                trigger.provider !== "youtube")),
          {
            message:
              "First Words viewer filters require First viewer message mode. Username matching is available only for Twitch and Kick; use a user ID for YouTube.",
          },
        ),
      ),
      inputKind: "chat",
      create: () =>
        ({
          type: "chat",
          provider: "twitch",
          commands: ["!hello"] as string[],
          permission: "everyone",
        }) as const,
    },
    timer: {
      label: "Timer",
      input: Schema.Struct({
        type: Schema.Literal("timer"),
        triggerId: Schema.optional(TriggerIdSchema),
        enabled: Schema.optional(Schema.Boolean),
        first: Schema.optional(Schema.Literals(["wait", "immediate"])),
        seconds: integer(10, 86400),
        liveOnly: Schema.Boolean,
        minMessages: Schema.optional(integer(0, 10000)),
        once: Schema.optional(Schema.Boolean),
        maxSeconds: Schema.optional(integer(10, 86400)),
      }),
      inputKind: "timer",
      create: () => ({ type: "timer", seconds: 900, liveOnly: true }) as const,
    },
  });
  const AutomationTriggerSchemas = catalogInputs(automationTriggerCatalog);
  const AutomationTriggerSchema = catalogSchema(AutomationTriggerSchemas);
  const AutomationObsOperationSchemas = defineCatalog({
    "record-chapter": Schema.Struct({
      type: Schema.Literal("record-chapter"),
      chapterName: draft
        ? string(2000)
        : string(2000).check(Schema.isMinLength(1)),
    }),
    "record-pause": Schema.Struct({
      type: Schema.Literal("record-pause"),
      paused: Schema.Boolean,
    }),
    ...automationObsExtraSchemas(draft),
    ...(draft
      ? AutomationRemoteOperationDraftSchemas
      : AutomationRemoteOperationSchemas),
    source: Schema.Struct({
      type: Schema.Literal("source"),
      scene: name,
      name,
      visible: Schema.Union([Schema.Boolean, Schema.Literal("toggle")]),
    }),
    filter: Schema.Struct({
      type: Schema.Literal("filter"),
      name,
      filter: name,
      enabled: Schema.Boolean,
    }),
    media: Schema.Struct({
      type: Schema.Literal("media"),
      name,
      action: Schema.Literals(obsMediaActions),
    }),
  });
  const AutomationObsOperationSchema = catalogSchema(
    AutomationObsOperationSchemas,
  );
  const output = Schema.optional(
    draft
      ? string(100)
      : name.check(Schema.isPattern(/^[a-z][a-z0-9_]{0,59}$/)),
  );
  const stepStruct = <const Fields extends Schema.Struct.Fields>(
    fields: Fields,
  ) =>
    Schema.Struct({
      ...fields,
      stepId: Schema.optional(TriggerIdSchema),
      enabled: Schema.optional(Schema.Boolean),
      comment: Schema.optional(string(2000)),
    });
  const automationStepCatalog = defineCatalog({
    script: {
      input: stepStruct({
        type: Schema.Literal("script"),
        source: string(scriptLimits.source),
        // The handler relies on the input shape promised by the action's triggers.
        typedTrigger: Schema.optional(Schema.Literal(true)),
        capabilities: ScriptCapabilitiesSchema,
        artifact: Schema.optional(ScriptArtifactSchema),
        output,
      }),
      structure: "step",
      effect: "external",
    },
    "streamlabs-wheel": {
      input: stepStruct({
        type: Schema.Literal("streamlabs-wheel"),
        output,
      }),
      structure: "step",
      effect: "external",
    },
    midi: {
      input: stepStruct({
        type: Schema.Literal("midi"),
        message: MidiOutputSchema,
        output,
      }),
      structure: "step",
      effect: "external",
    },
    "core-control": {
      input: stepStruct({
        type: Schema.Literal("core-control"),
        bindings: Schema.optional(StepBindingsSchema),
        operation: draft
          ? CoreControlOperationDraftSchema
          : CoreControlOperationSchema,
        output,
      }),
      structure: "step",
      effect: "internal",
    },
    elgato: {
      input: stepStruct({
        type: Schema.Literal("elgato"),
        bindings: Schema.optional(StepBindingsSchema),
        operation: draft ? ElgatoOperationDraftSchema : ElgatoOperationSchema,
        output,
      }),
      structure: "step",
      effect: "external",
    },
    "core-desktop": {
      input: stepStruct({
        type: Schema.Literal("core-desktop"),
        bindings: Schema.optional(StepBindingsSchema),
        operation: draft
          ? AutomationCoreDesktopOperationDraftSchema
          : AutomationCoreDesktopOperationSchema,
        output,
      }),
      structure: "step",
      effect: "external",
    },
    core: {
      input: stepStruct({
        type: Schema.Literal("core"),
        bindings: Schema.optional(StepBindingsSchema),
        operation: draft
          ? AutomationCoreOperationDraftSchema
          : AutomationCoreOperationSchema,
        output,
      }),
      structure: "step",
      effect: "internal",
    },
    points: {
      input: stepStruct({
        type: Schema.Literal("points"),
        bindings: Schema.optional(StepBindingsSchema),
        operation: automationPointsOperationSchema(draft),
        output,
      }),
      structure: "step",
      effect: "internal",
    },
    quote: {
      input: stepStruct({
        type: Schema.Literal("quote"),
        bindings: Schema.optional(StepBindingsSchema),
        operation: AutomationQuoteOperationSchema,
        output,
      }),
      structure: "step",
      effect: "internal",
    },
    audio: {
      input: stepStruct({
        type: Schema.Literal("audio"),
        bindings: Schema.optional(StepBindingsSchema),
        operation: AutomationAudioSchema,
        output,
      }),
      structure: "step",
      effect: "external",
    },
    discord: {
      input: stepStruct({
        type: Schema.Literal("discord"),
        connectionId: name,
        forumAction: Schema.optional(Schema.Literals(["create", "edit"])),
        threadName: Schema.optional(string(100)),
        threadId: Schema.optional(string(200)),
        messageId: Schema.optional(string(200)),
        content: draft
          ? string(2000)
          : string(2000).check(Schema.isMinLength(1)),
        username: Schema.optional(string(80)),
        avatarUrl: Schema.optional(string(2000)),
        tts: Schema.optional(Schema.Boolean),
        allowedMentions: Schema.optional(
          Schema.Struct({
            users: Schema.Boolean,
            roles: Schema.Boolean,
            everyone: Schema.Boolean,
          }),
        ),
        output,
      }),
      structure: "step",
      effect: "external",
    },
    http: {
      input: stepStruct({
        type: Schema.Literal("http"),
        request: draft
          ? AutomationHttpRequestDraftSchema
          : AutomationHttpRequestSchema,
        output,
      }),
      structure: "step",
      effect: "external",
    },
    platform: {
      input: stepStruct({
        type: Schema.Literal("platform"),
        bindings: Schema.optional(StepBindingsSchema),
        operation: draft
          ? AutomationPlatformOperationDraftSchema
          : AutomationPlatformOperationSchema,
        output,
      }),
      structure: "step",
      effect: "external",
    },
    if: {
      input: stepStruct({
        type: Schema.Literal("if"),
        condition: AutomationConditionSchema,
      }),
      structure: "block",
      effect: "internal",
    },
    else: {
      input: stepStruct({ type: Schema.Literal("else") }),
      structure: "branch",
      effect: "internal",
    },
    end: {
      input: stepStruct({ type: Schema.Literal("end") }),
      structure: "end",
      effect: "internal",
    },
    calculate: {
      input: stepStruct({
        type: Schema.Literal("calculate"),
        key: draft
          ? string(60)
          : name.check(Schema.isPattern(/^[a-z][a-z0-9_]{0,59}$/)),
        operation: AutomationCalculationSchema,
        literalOperands: Schema.optional(AutomationRuntimeFieldsSchema),
      }),
      structure: "step",
      effect: "internal",
    },
    repeat: {
      input: stepStruct({
        type: Schema.Literal("repeat"),
        count: integer(1, 100),
        iteration: Schema.optional(
          draft
            ? string(60)
            : name.check(Schema.isPattern(/^[a-z][a-z0-9_]{0,59}$/)),
        ),
      }),
      structure: "loop",
      effect: "internal",
    },
    while: {
      input: stepStruct({
        type: Schema.Literal("while"),
        condition: AutomationConditionSchema,
        maxIterations: integer(1, 100),
        iteration: Schema.optional(
          draft
            ? string(60)
            : name.check(Schema.isPattern(/^[a-z][a-z0-9_]{0,59}$/)),
        ),
      }),
      structure: "loop",
      effect: "internal",
    },
    foreach: {
      input: stepStruct({
        type: Schema.Literal("foreach"),
        collection: string(2000),
        item: draft
          ? string(60)
          : name.check(Schema.isPattern(/^[a-z][a-z0-9_]{0,59}$/)),
        iteration: Schema.optional(
          draft
            ? string(60)
            : name.check(Schema.isPattern(/^[a-z][a-z0-9_]{0,59}$/)),
        ),
        maxItems: integer(1, 100),
      }),
      structure: "loop",
      effect: "internal",
    },
    signal: {
      input: stepStruct({
        type: Schema.Literal("signal"),
        operation: AutomationSignalSchema,
        output,
      }),
      structure: "step",
      effect: "internal",
    },
    try: {
      input: stepStruct({ type: Schema.Literal("try") }),
      structure: "block",
      effect: "internal",
    },
    catch: {
      input: stepStruct({
        type: Schema.Literal("catch"),
        outcome: Schema.Literals(["failure", "unknown"]),
      }),
      structure: "branch",
      effect: "internal",
    },
    break: {
      input: stepStruct({ type: Schema.Literal("break") }),
      structure: "step",
      effect: "internal",
    },
    continue: {
      input: stepStruct({ type: Schema.Literal("continue") }),
      structure: "step",
      effect: "internal",
    },
    log: {
      input: stepStruct({
        type: Schema.Literal("log"),
        message: string(2000),
        fields: AutomationRuntimeFieldsSchema,
        level: Schema.optional(Schema.Literals(["debug", "info", "warning"])),
      }),
      structure: "step",
      effect: "internal",
    },
    "obs-request": {
      input: stepStruct({
        type: Schema.Literal("obs-request"),
        connectionId: obsTarget,
        request: draft
          ? AutomationObsRequestDraftSchema
          : AutomationObsRequestSchema,
        output,
      }),
      structure: "step",
      effect: "external",
    },
    "first-words-reset": {
      input: stepStruct({
        type: Schema.Literal("first-words-reset"),
        provider: ProviderSchema,
        policy: Schema.Literal("until-reset"),
        output,
      }),
      structure: "step",
      effect: "external",
    },
    "obs-read": {
      input: stepStruct({
        type: Schema.Literal("obs-read"),
        connectionId: obsTarget,
        bindings: Schema.optional(StepBindingsSchema),
        operation: AutomationObsReadSchema,
        output,
      }),
      structure: "step",
      effect: "read",
    },
    switch: {
      input: stepStruct({ type: Schema.Literal("switch"), field: name }),
      structure: "block",
      effect: "internal",
    },
    case: {
      input: stepStruct({
        type: Schema.Literal("case"),
        value: AutomationScalarSchema,
      }),
      structure: "branch",
      effect: "internal",
    },
    default: {
      input: stepStruct({ type: Schema.Literal("default") }),
      structure: "branch",
      effect: "internal",
    },
    random: {
      input: stepStruct({ type: Schema.Literal("random") }),
      structure: "block",
      effect: "internal",
    },
    choice: {
      input: stepStruct({
        type: Schema.Literal("choice"),
        weight: integer(1, 1000),
      }),
      structure: "branch",
      effect: "internal",
    },
    obs: {
      input: stepStruct({
        type: Schema.Literal("obs"),
        connectionId: obsTarget,
        bindings: Schema.optional(StepBindingsSchema),
        operation: AutomationObsOperationSchema,
        output,
      }),
      structure: "step",
      effect: "external",
    },
    chat: {
      input: stepStruct({
        type: Schema.Literal("chat"),
        output,
        provider: ProviderSchema,
        text: draft ? string(2000) : string(2000).check(Schema.isMinLength(1)),
        twitchCommandApp: Schema.optional(
          string(128).check(Schema.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9._-]+$/u)),
        ),
        replyToMessageId: Schema.optional(string(2000)),
        pin: Schema.optional(Schema.Boolean),
        replyToChannelId: Schema.optional(string(500)),
        ...kickChatOptions,
        ...youtubeChatOptions,
        ...twitchChatOptions,
      }).check(
        Schema.makeFilter(
          (value) =>
            draft ||
            (value.twitchCommandApp &&
            (value.provider !== "twitch" ||
              value.twitchSender === "bot" ||
              value.twitchFallback ||
              value.pin ||
              value.replyToMessageId !== undefined)
              ? "App commands must be plain messages from the selected Twitch broadcaster."
              : undefined) ||
            kickChatOptionsError(value) ||
            youtubeChatOptionsError(value) ||
            twitchChatOptionsError(value) ||
            (value.provider === "twitch"
              ? twitchChatStepError(value, false)
              : value.provider === "youtube"
                ? youtubeChatStepError(value, false)
                : value.pin !== undefined
                  ? "Pin is supported only for Twitch."
                  : kickChatError({ ...value, provider: "kick" }, false)) ||
            true,
        ),
      ),
      structure: "step",
      effect: "external",
    },
    delay: {
      input: stepStruct({
        type: Schema.Literal("delay"),
        milliseconds: integer(0, 300000),
      }),
      structure: "step",
      effect: "internal",
    },
    value: {
      input: stepStruct({
        type: Schema.Literal("value"),
        scope: Schema.Literals([
          "global",
          "viewer",
          "local",
          "temporary_global",
          "temporary_viewer",
          "stream_viewer",
        ]),
        key: name,
        operation: Schema.Literals(["set", "increment", "max", "compare-set"]),
        value: AutomationValueSchema,
        expectation: Schema.optional(
          Schema.Union([
            Schema.Struct({ type: Schema.Literal("missing") }),
            Schema.Struct({
              type: Schema.Literal("value"),
              value: AutomationValueSchema,
            }),
          ]),
        ),
        output,
      }),
      structure: "step",
      effect: "internal",
    },
    condition: {
      input: stepStruct({
        type: Schema.Literal("condition"),
        condition: AutomationConditionSchema,
        skip: integer(0, 64),
      }),
      structure: "step",
      effect: "internal",
    },
    call: {
      input: stepStruct({
        type: Schema.Literal("call"),
        automationId: name,
        arguments: Schema.optional(AutomationRuntimeFieldsSchema),
        output,
      }),
      structure: "step",
      effect: "internal",
    },
    enqueue: {
      input: stepStruct({
        type: Schema.Literal("enqueue"),
        automationId: name,
        arguments: Schema.optional(AutomationRuntimeFieldsSchema),
        output,
        completion: Schema.Union([
          Schema.Struct({ type: Schema.Literal("continue") }),
          Schema.Struct({
            type: Schema.Literal("wait"),
            timeoutMs: integer(1, 900000),
            cancelChildren: Schema.optional(Schema.Boolean),
            parallel: Schema.optional(
              Schema.Struct({
                argument: draft
                  ? string(60)
                  : name.check(Schema.isPattern(/^[a-z][a-z0-9_]{0,59}$/)),
                values: list(AutomationValueSchema, 4).check(
                  Schema.isMinLength(2),
                ),
              }),
            ),
            guard: Schema.optional(
              Schema.Struct({
                field: name.check(Schema.isPattern(/^[a-z][a-z0-9_]{0,59}$/)),
              }),
            ),
          }),
        ]),
      }),
      structure: "step",
      effect: "internal",
    },
    alert: {
      input: stepStruct({
        type: Schema.Literal("alert"),
        output,
        overlayId: name,
        layerId: name,
      }),
      structure: "step",
      effect: "external",
    },
    stop: {
      input: stepStruct({ type: Schema.Literal("stop") }),
      structure: "step",
      effect: "internal",
    },
  } as const);
  const AutomationStepSchemas = catalogInputs(automationStepCatalog);
  const automationStepStructure = catalogProperty(
    automationStepCatalog,
    "structure",
  );
  const AutomationStepSchema = catalogSchema(AutomationStepSchemas);
  const AutomationDefinitionSchema = Schema.Struct({
    id: name,
    name,
    queue: name,
    argumentSchema: Schema.optional(ActionArgumentsSchema),
    queuePriority: Schema.optional(Schema.Literals(["normal", "high"])),
    group: Schema.optional(string(100)),
    favorite: Schema.optional(Schema.Boolean),
    triggers: draft
      ? list(AutomationTriggerSchema, 8)
      : list(AutomationTriggerSchema, 8).check(Schema.isMinLength(1)),
    conditionMatch: Schema.optional(Schema.Literals(["all", "any"])),
    conditions: list(AutomationConditionSchema, 16),
    cooldownSeconds: integer(0, 86400),
    userCooldownSeconds: integer(0, 86400),
    steps: draft
      ? list(AutomationStepSchema, 64)
      : list(AutomationStepSchema, 64).check(Schema.isMinLength(1)),
  }).check(
    Schema.makeFilter((def) => {
      if (draft) return true;
      const issues: Schema.FilterIssue[] = [];
      const stepIds = new Set<string>();
      def.steps.forEach(({ stepId }, index) => {
        if (!stepId) return;
        if (stepIds.has(stepId))
          issues.push({
            path: ["steps", index, "stepId"],
            issue: "Use a distinct ID for each step in the action.",
          });
        stepIds.add(stepId);
      });
      if (
        requiresActionArguments(def.argumentSchema) &&
        def.triggers.some((trigger) => trigger.type !== "manual")
      ) {
        issues.push({
          path: ["argumentSchema"],
          issue:
            "Only manual actions can require caller arguments. Give automatic triggers defaults or read the triggering event.",
        });
      }
      const firstPolicies = new Set(
        def.triggers
          .filter((t) => t.type === "chat" && t.mode === "first")
          .map((t) =>
            t.type === "chat" ? (t.firstWordsPolicy ?? "session") : "session",
          ),
      );
      if (firstPolicies.size > 1)
        issues.push({
          path: ["triggers"],
          issue:
            "Use one First Words policy per action. Put different policies in separate actions.",
        });
      for (const [index, trigger] of def.triggers.entries()) {
        if (trigger.type === "chat") {
          if (
            (trigger.mode ?? "command") === "command" &&
            trigger.commands.some((c) => !/^![a-z0-9_+-]{1,40}$/i.test(c))
          )
            issues.push({
              path: ["triggers", index, "commands"],
              issue:
                "Commands must start with ! and contain letters, numbers, plus signs, underscores or hyphens",
            });
          if (
            !["any", "first"].includes(trigger.mode ?? "command") &&
            trigger.commands.length === 0
          )
            issues.push({
              path: ["triggers", index, "commands"],
              issue: "Add at least one chat pattern",
            });
          if (
            trigger.arguments?.some(
              (arg) => !/^[a-z][a-z0-9_]{0,59}$/.test(arg.name),
            ) ||
            new Set(trigger.arguments?.map((arg) => arg.name)).size !==
              (trigger.arguments?.length ?? 0)
          )
            issues.push({
              path: ["triggers", index, "arguments"],
              issue: "Argument names must be unique lowercase identifiers",
            });
        }
        if (
          trigger.type === "timer" &&
          trigger.maxSeconds !== undefined &&
          trigger.maxSeconds < trigger.seconds
        )
          issues.push({
            path: ["triggers", index, "maxSeconds"],
            issue: "Timer maximum must be at least its interval",
          });
      }
      for (const [index, step] of def.steps.entries()) {
        if ("bindings" in step && step.bindings?.length) {
          const issue = validateBindings(step, def.steps.slice(0, index));
          if (issue) issues.push({ path: ["steps", index, "bindings"], issue });
        }
        if (
          step.type === "enqueue" &&
          step.completion.type === "wait" &&
          step.completion.parallel &&
          (Object.keys(step.arguments ?? {}).length >= 64 ||
            Object.hasOwn(
              step.arguments ?? {},
              step.completion.parallel.argument,
            ))
        )
          issues.push({
            path: ["steps", index, "completion", "parallel", "argument"],
            issue: "Reserve one distinct argument for the parallel values",
          });
        if (
          (step.type === "call" || step.type === "enqueue") &&
          Object.keys(step.arguments ?? {}).some(
            (key) => !/^[a-z][a-z0-9_]{0,59}$/.test(key),
          )
        )
          issues.push({
            path: ["steps", index, "arguments"],
            issue: "Argument names use lowercase identifiers",
          });
        if (step.type !== "value") continue;
        if (!/^[a-z][a-z0-9_]{0,59}$/.test(step.key))
          issues.push({
            path: ["steps", index, "key"],
            issue: "Value keys use lowercase identifiers",
          });
        if (
          ["increment", "max"].includes(step.operation) &&
          typeof step.value !== "number"
        )
          issues.push({
            path: ["steps", index, "value"],
            issue: "Numeric mutations require numbers",
          });
        if (step.operation === "compare-set" && step.expectation === undefined)
          issues.push({
            path: ["steps", index, "expectation"],
            issue:
              "Compare-set requires an explicit missing or value expectation",
          });
      }
      return issues;
    }),
  );
  return {
    AutomationConditionSchema,
    automationTriggerCatalog,
    AutomationTriggerSchemas,
    AutomationTriggerSchema,
    AutomationObsOperationSchemas,
    AutomationObsOperationSchema,
    automationStepCatalog,
    automationStepStructure,
    AutomationStepSchemas,
    AutomationStepSchema,
    AutomationDefinitionSchema,
  };
}
const integer = boundedInteger;
export const {
  automationTriggerCatalog,
  automationStepCatalog,
  automationStepStructure,
  AutomationTriggerSchemas,
  AutomationStepSchemas,
  AutomationObsOperationSchemas,
  AutomationConditionSchema,
  AutomationTriggerSchema,
  AutomationObsOperationSchema,
  AutomationStepSchema,
  AutomationDefinitionSchema,
} = automationSchemas(false);
export const CommunityActionDefinitionSchema = automationSchemas(
  false,
  true,
).AutomationDefinitionSchema;
/** Local recovery includes unfinished edits and installed app setting references. */
const recoverySchemas = automationSchemas(true, true);
export const AutomationRecoverySchema =
  recoverySchemas.AutomationDefinitionSchema;
export const AutomationStepRecoverySchema =
  recoverySchemas.AutomationStepSchema;
export const parseAutomationDraft = Schema.decodeUnknownSync(
  AutomationRecoverySchema,
);
export type AutomationObsOperation = Schema.Schema.Type<
  typeof AutomationObsOperationSchema
>;
/** Compiled instructions are never accepted as author steps. Old pinned plans remain valid. */
export const AutomationPlanStepSchema = Schema.Union([
  AutomationStepSchema,
  Schema.Struct({
    type: Schema.Literal("foreach-enter"),
    id: name,
    collection: string(2000),
    maxItems: integer(1, 100),
    end: integer(0, 256),
  }),
  Schema.Struct({
    type: Schema.Literal("foreach-item"),
    id: name,
    index: integer(0, 99),
    item: name,
    iteration: Schema.optional(name),
    target: integer(0, 256),
  }),
  Schema.Struct({ type: Schema.Literal("foreach-exit"), id: name }),
  Schema.Struct({
    type: Schema.Literal("try-enter"),
    end: integer(0, 256),
    failureTarget: Schema.optional(integer(0, 256)),
    unknownTarget: Schema.optional(integer(0, 256)),
  }),
  Schema.Struct({ type: Schema.Literal("try-exit") }),
  Schema.Struct({
    type: Schema.Literal("while-limit"),
    condition: AutomationConditionSchema,
    maxIterations: integer(1, 100),
  }),
  Schema.Struct({
    type: Schema.Literal("switch-jump"),
    field: name,
    cases: list(
      Schema.Struct({ value: AutomationScalarSchema, target: integer(0, 256) }),
      64,
    ),
    fallback: integer(0, 256),
  }),
  Schema.Struct({
    type: Schema.Literal("random-jump"),
    choices: list(
      Schema.Struct({ weight: integer(1, 1000), target: integer(0, 256) }),
      64,
    ),
  }),
  Schema.Struct({
    type: Schema.Literal("jump"),
    reason: Schema.optional(Schema.Literals(["break", "continue", "while"])),
    target: integer(0, 256),
    condition: Schema.optional(AutomationConditionSchema),
  }),
  Schema.Struct({
    type: Schema.Literal("scope-enter"),
    argumentSchema: Schema.optional(ActionArgumentsSchema),
    arguments: AutomationRuntimeFieldsSchema,
  }),
  Schema.Struct({
    type: Schema.Literal("scope-exit"),
    output: Schema.optional(name),
  }),
]);
export type AutomationPlanStep = Schema.Schema.Type<
  typeof AutomationPlanStepSchema
>;
export const AutomationSavedSchema = Schema.Struct({
  controlRevision: Schema.optional(integer(1, Number.MAX_SAFE_INTEGER)),
  definition: AutomationDefinitionSchema,
  revision: integer(1, Number.MAX_SAFE_INTEGER),
  enabled: Schema.Boolean,
});
export const AutomationDraftSchema = Schema.Struct({
  definition: AutomationDefinitionSchema,
  revision: integer(1, Number.MAX_SAFE_INTEGER),
});
export type AutomationDraft = Schema.Schema.Type<typeof AutomationDraftSchema>;
/** Deploy a self-contained catalog atomically; editing a draft never invokes this. */
export const AutomationActivationSchema = Schema.Struct({
  operationId: string(160).check(Schema.isMinLength(1)),
  expectedGeneration: integer(0, Number.MAX_SAFE_INTEGER),
  definitions: Schema.Array(
    Schema.Struct({
      ...AutomationDraftSchema.fields,
      enabled: Schema.Boolean,
      // Studio resolves app bindings at this settings revision. Live checks
      // it before accepting the new immutable action snapshot.
      communityRevision: Schema.optional(integer(1, Number.MAX_SAFE_INTEGER)),
    }),
  ).check(Schema.isMaxLength(automationHostCatalogLimits.definitions)),
});
export type AutomationActivation = Schema.Schema.Type<
  typeof AutomationActivationSchema
>;
export const automationDeploymentBytes =
  automationHostCatalogLimits.deploymentBytes;
export const AutomationActivationReceiptSchema = Schema.Struct({
  operationId: string(160),
  generation: integer(1, Number.MAX_SAFE_INTEGER),
  contentHash: string(64),
  activatedAt: Schema.Number,
});
export type AutomationActivationReceipt = Schema.Schema.Type<
  typeof AutomationActivationReceiptSchema
>;
export const AutomationDeploymentStatusSchema = Schema.Union([
  Schema.Struct({ status: Schema.Literal("none") }),
  Schema.Struct({
    status: Schema.Literal("pending"),
    request: AutomationActivationSchema,
  }),
  Schema.Struct({
    status: Schema.Literal("active"),
    request: AutomationActivationSchema,
    receipt: AutomationActivationReceiptSchema,
  }),
  Schema.Struct({
    status: Schema.Literal("failed"),
    request: AutomationActivationSchema,
    error: string(2000),
  }),
]);
export type AutomationDeploymentStatus = Schema.Schema.Type<
  typeof AutomationDeploymentStatusSchema
>;
export const AutomationDraftDeploymentSchema = Schema.Struct({
  commandApproval: Schema.optional(
    string(64).check(Schema.isPattern(/^[a-f0-9]{64}$/)),
  ),
  expectedGeneration: integer(0, Number.MAX_SAFE_INTEGER),
  drafts: Schema.Array(
    Schema.Struct({
      id: name,
      expectedRevision: integer(1, Number.MAX_SAFE_INTEGER),
      enabled: Schema.Boolean,
      expectedSettingsRevision: Schema.optional(
        integer(1, Number.MAX_SAFE_INTEGER),
      ),
      bindings: Schema.optional(
        list(
          Schema.Struct({
            trigger: integer(0, 7),
            commands: list(Schema.NullOr(name), 10),
          }),
          8,
        ),
      ),
    }),
  ).check(Schema.isMaxLength(automationHostCatalogLimits.definitions)),
});
export const AutomationQueueSchema = Schema.Struct({
  name,
  concurrency: integer(1, 4),
  paused: Schema.Boolean,
  revision: integer(0, Number.MAX_SAFE_INTEGER),
});
/** A live controller, companion or extension can only call a published manual entry point. */
export function isCallableManualTrigger(
  trigger: AutomationDefinition["triggers"][number],
) {
  return (
    trigger.type === "manual" && trigger.enabled !== false && !trigger.test
  );
}

export function requiresActionArguments(
  schema: AutomationDefinition["argumentSchema"],
) {
  return (
    schema !== undefined &&
    Object.values(schema).some((field) => field.required)
  );
}
/** Controllers without an argument payload cannot start actions that require caller data. */
export function canRunManuallyWithoutArguments(
  definition: AutomationDefinition,
) {
  return (
    definition.triggers.some(isCallableManualTrigger) &&
    !requiresActionArguments(definition.argumentSchema)
  );
}

export const AutomationInputSchema = Schema.Struct({
  // Canonical event IDs may JSON-escape a complete 512-byte provider identity.
  id: string(2048).check(Schema.isMinLength(1)),
  type: Schema.Literals(["manual", "event", "chat", "timer"]),
  source: string(100),
  event: string(120),
  userId: string(512),
  broadcastId: Schema.optional(string(36)),
  alertProjection: Schema.optional(AlertProjectionSchema),
  companion: Schema.optional(CompanionOriginSchema),
  /** Set only by authenticated Twitch chat admission, outside author fields. */
  twitchChatOrigin: Schema.optional(
    Schema.Struct({ accountId: string(128), observedAt: Schema.Number }),
  ),
  fields: AutomationRuntimeFieldsSchema,
  valueTriggerChain: Schema.optional(list(name, 64)),
});
export const AutomationStepSourceSchema = Schema.Struct({
  stepId: Schema.optional(TriggerIdSchema),
  automationId: name,
  name,
  stepIndex: integer(0, 63),
});
export const AutomationDependenciesSchema = list(
  Schema.Struct({
    definition: AutomationSavedSchema,
    plan: Schema.NullOr(
      list(
        Schema.Struct({
          step: AutomationPlanStepSchema,
          source: AutomationStepSourceSchema,
        }),
        256,
      ),
    ),
  }),
  100,
);
const log = Schema.Struct({
  scriptCalls: Schema.optional(
    Schema.Array(ScriptCallSchema).check(
      Schema.isMaxLength(scriptLimits.calls),
    ),
  ),
  index: integer(0, 256),
  type: string(30),
  status: Schema.Literals([
    "planned",
    "running",
    "waiting",
    "complete",
    "skipped",
    "failed",
    "unknown",
    "cancelled",
  ]),
  message: AutomationRuntimeTextSchema,
  level: Schema.optional(Schema.Literals(["debug", "info", "warning"])),
  at: Schema.Number,
  startedAt: Schema.optional(Schema.Number),
  finishedAt: Schema.optional(Schema.Number),
  resolved: Schema.optional(AutomationStepSchema),
  prepared: Schema.optional(AutomationPreparedPlanSchema),
  selection_draw: Schema.optional(
    Schema.Number.check(
      Schema.isFinite(),
      Schema.isGreaterThanOrEqualTo(0),
      Schema.isLessThan(1),
    ),
  ),
  progress: Schema.optional(AutomationMutationProgressSchema),
  output: Schema.optional(AutomationRuntimeFieldsSchema),
  before: Schema.optional(AutomationValueSchema),
  after: Schema.optional(AutomationValueSchema),
});
const contextValues = Schema.Record(string(201), AutomationValueSchema).check(
  Schema.makeFilter(
    (v) => Object.keys(v).length <= 128 || "Too many context values",
  ),
);
export const AutomationContextSnapshotSchema = Schema.Struct({
  broadcastDependency: Schema.optional(string(36)),
  frames: list(
    Schema.Struct({
      locals: AutomationRuntimeFieldsSchema,
      args: AutomationRuntimeFieldsSchema,
      results: contextValues,
      collections: Schema.optional(
        Schema.Record(
          string(100),
          Schema.Struct({
            values: list(AutomationValueSchema, 100),
            end: integer(0, 256),
          }),
        ).check(
          Schema.makeFilter(
            (v) => Object.keys(v).length <= 8 || "Too many active collections",
          ),
        ),
      ),
    }),
    8,
  ).check(Schema.isMinLength(1)),
  simulated: contextValues,
  traceBytes: integer(0, 262144),
  handlers: Schema.optional(
    list(
      Schema.Struct({
        start: integer(0, 256),
        frameDepth: integer(1, 8),
        end: integer(0, 256),
        failureTarget: Schema.optional(integer(0, 256)),
        unknownTarget: Schema.optional(integer(0, 256)),
      }),
      8,
    ),
  ),
  failure: Schema.optional(
    Schema.Struct({
      message: string(2000),
      outcome: Schema.Literals(["failure", "unknown"]),
    }),
  ),
});
export type AutomationContextSnapshot = Schema.Schema.Type<
  typeof AutomationContextSnapshotSchema
>;
export const AutomationCheckpointSchema = Schema.Union([
  Schema.Struct({
    index: integer(0, 255),
    childRunId: name,
    siblings: Schema.optional(list(name, 3)),
    cancelChildren: Schema.optional(Schema.Boolean),
    deadline: Schema.Number,
    context: AutomationContextSnapshotSchema,
  }),
  Schema.Struct({
    type: Schema.Literal("signal"),
    inlineIdentity: Schema.optional(string(300)),
    registeredAt: Schema.Number,
    order: Schema.Number,
    index: integer(0, 255),
    name,
    correlation: string(100),
    deadline: Schema.Number,
    context: AutomationContextSnapshotSchema,
    outcome: Schema.optional(
      Schema.Struct({
        receivedAt: Schema.Number,
        fields: AutomationRuntimeFieldsSchema,
      }),
    ),
  }),
]);
const runFields = {
  id: name,
  automationId: name,
  name,
  revision: Schema.Number,
  queue: name,
  queuePriority: Schema.optional(Schema.Literals(["normal", "high"])),
  createdAt: Schema.Number,
  updatedAt: Schema.Number,
  input: AutomationInputSchema,
  matchedTriggerId: Schema.optional(TriggerIdSchema),
  ownerControl: Schema.optional(
    Schema.Struct({
      ...OwnerControlSubmissionSchema.fields,
      message: Schema.optional(OwnerMessageReferenceSchema),
    }),
  ),
  dryRun: Schema.Boolean,
  bypassQueue: Schema.optional(Schema.Boolean),
  steps: list(AutomationPlanStepSchema, 256),
  dependencies: AutomationDependenciesSchema,
  log: list(log, 256),
  cancelRequested: Schema.Boolean,
  startedAt: Schema.optional(Schema.Number),
  finishedAt: Schema.optional(Schema.Number),
  completionReason: Schema.optional(
    Schema.Literals(["finished", "stop", "condition"]),
  ),
  sources: Schema.optional(list(AutomationStepSourceSchema, 256)),
  parentRunId: Schema.optional(name),
  broadcastDependency: Schema.optional(string(36)),
  ancestry: Schema.optional(list(name, 8)),
  arguments: Schema.optional(AutomationRuntimeFieldsSchema),
  developerOperation: Schema.optional(
    Schema.Struct({
      principal: Schema.String,
      operation: Schema.Literals(developerOperationIds),
      connectionId: Schema.optional(Schema.String),
      input: Schema.optional(AutomationRuntimeFieldsSchema),
    }),
  ),
  communityCall: Schema.optional(
    Schema.Struct({
      appId: name,
      slot: name,
      selection: string(64),
      caller: name,
      callerRevision: Schema.Int,
    }),
  ),
  result: Schema.optional(AutomationRuntimeFieldsSchema),
  checkpoint: Schema.optional(Schema.NullOr(AutomationCheckpointSchema)),
  previewValues: Schema.optional(
    Schema.Record(string(100), AutomationValueSchema).check(
      Schema.makeFilter(
        (v) => Object.keys(v).length <= 128 || "Too many preview values",
      ),
    ),
  ),
};
export const AutomationRunSchema = Schema.Union([
  Schema.Struct({ ...runFields, status: Schema.Literal("queued") }),
  Schema.Struct({ ...runFields, status: Schema.Literal("running") }),
  Schema.Struct({
    ...runFields,
    status: Schema.Literal("waiting"),
    checkpoint: AutomationCheckpointSchema,
  }),
  Schema.Struct({ ...runFields, status: Schema.Literal("completed") }),
  Schema.Struct({ ...runFields, status: Schema.Literal("cancelled") }),
  Schema.Struct({
    ...runFields,
    status: Schema.Literal("failed"),
    error: string(2000),
  }),
  Schema.Struct({
    ...runFields,
    status: Schema.Literal("interrupted"),
    error: string(2000),
  }),
]);
export const AutomationRunSummarySchema = Schema.Struct({
  id: name,
  automationId: name,
  name,
  queue: name,
  status: Schema.Literals([
    "queued",
    "running",
    "waiting",
    "completed",
    "cancelled",
    "failed",
    "interrupted",
  ]),
  revision: Schema.Number,
  createdAt: Schema.Number,
  updatedAt: Schema.Number,
  startedAt: Schema.optional(Schema.Number),
  finishedAt: Schema.optional(Schema.Number),
  dryRun: Schema.Boolean,
  cancelRequested: Schema.Boolean,
  stepCount: Schema.Number,
  currentStep: Schema.optional(
    Schema.Struct({
      index: log.fields.index,
      type: log.fields.type,
      status: log.fields.status,
    }),
  ),
  waiting: Schema.optional(
    Schema.Literals([
      "paused",
      "queue-busy",
      "workers-busy",
      "ready",
      "child",
      "signal",
    ]),
  ),
});
export const AutomationQueueViewSchema = Schema.Struct({
  ...AutomationQueueSchema.fields,
  pending: Schema.Number,
  running: Schema.Number,
  waiting: Schema.Number,
  oldestQueuedAt: Schema.NullOr(Schema.Number),
});
export const AutomationHistoryCursorSchema = Schema.Struct({
  createdAt: Schema.Number,
  id: name,
});
export type AutomationRunSummary = Schema.Schema.Type<
  typeof AutomationRunSummarySchema
>;
export const AutomationBundleSchema = Schema.Struct({
  format: Schema.Literal("stream3.automations"),
  version: Schema.Literal(1),
  metadata: Schema.optional(
    Schema.Struct({
      name: string(200),
      author: string(200),
      version: Schema.optional(string(100)),
      description: string(2000),
    }),
  ),
  definitions: list(AutomationDefinitionSchema, 100),
});
export const CommunityActionBundleSchema = Schema.Struct({
  ...AutomationBundleSchema.fields,
  definitions: list(CommunityActionDefinitionSchema, 100),
});
export type AutomationBundle = Schema.Schema.Type<
  typeof AutomationBundleSchema
>;
export const AutomationAdmissionSchema = Schema.Struct({
  id: name,
  at: Schema.Number,
  automationId: name,
  inputId: string(1024),
  source: string(100),
  reason: string(100),
  runId: Schema.NullOr(name),
});
export type AutomationAdmission = Schema.Schema.Type<
  typeof AutomationAdmissionSchema
>;
export type AutomationDefinition = Schema.Schema.Type<
  typeof AutomationDefinitionSchema
>;
export type AutomationStep = Schema.Schema.Type<typeof AutomationStepSchema>;
export type AutomationSaved = Schema.Schema.Type<typeof AutomationSavedSchema>;
export type AutomationQueue = Schema.Schema.Type<typeof AutomationQueueSchema>;
export type AutomationInput = Schema.Schema.Type<typeof AutomationInputSchema>;
export type AutomationRun = Schema.Schema.Type<typeof AutomationRunSchema>;
export type AutomationCondition = Schema.Schema.Type<
  typeof AutomationConditionSchema
>;
export type AutomationFields = Schema.Schema.Type<
  typeof AutomationFieldsSchema
>;
export type AutomationScalar = Schema.Schema.Type<
  typeof AutomationScalarSchema
>;
export const parseAutomation = Schema.decodeUnknownSync(
  AutomationDefinitionSchema,
  { onExcessProperty: "error" },
);
export const parseAutomationBundle = Schema.decodeUnknownSync(
  AutomationBundleSchema,
  { onExcessProperty: "error" },
);
export function automationCondition(
  condition: AutomationCondition,
  fields: AutomationRuntimeFields,
): boolean {
  const value = Object.hasOwn(fields, condition.field)
    ? fields[condition.field]
    : undefined;
  switch (condition.operator) {
    case "exists":
      return value !== undefined && value !== null;
    case "not-exists":
      return value === undefined || value === null;
    case "starts-with":
    case "ends-with":
      return (
        typeof value === "string" &&
        typeof condition.value === "string" &&
        (condition.operator === "starts-with"
          ? value.startsWith(condition.value)
          : value.endsWith(condition.value))
      );
    case "greater-or-equal":
    case "less-or-equal":
      return (
        typeof value === "number" &&
        typeof condition.value === "number" &&
        (condition.operator === "greater-or-equal"
          ? value >= condition.value
          : value <= condition.value)
      );
    case "equals":
      return value !== undefined && value === condition.value;
    case "not-equals":
      return value !== undefined && value !== condition.value;
    case "contains":
      return (
        typeof value === "string" &&
        typeof condition.value === "string" &&
        value.includes(condition.value)
      );
    case "greater":
      return (
        typeof value === "number" &&
        typeof condition.value === "number" &&
        value > condition.value
      );
    case "less":
      return (
        typeof value === "number" &&
        typeof condition.value === "number" &&
        value < condition.value
      );
    default:
      return unreachable(condition.operator);
  }
}

const automationReferencePattern =
  /\{\{\s*(!?)\s*([\w.]+|\["(?:[^"\\]|\\.)*"\])\s*\}\}/g;
export function automationReferences(text: string): string[] {
  return Array.from(text.matchAll(automationReferencePattern), (match) =>
    automationReferenceKey(match[2]),
  );
}
function automationReferenceKey(raw: string): string {
  if (!raw.startsWith("[")) return raw;
  try {
    return JSON.parse(raw)[0];
  } catch {
    throw new AutomationReferenceError(
      "Malformed quoted automation reference; use a JSON string key",
    );
  }
}
function validateRequiredAutomationReferences(text: string) {
  if (/\{\{\s*!/.test(text.replace(automationReferencePattern, "")))
    throw new AutomationReferenceError(
      'Malformed required automation reference; use {{!field}} or {{!["field key"]}}',
    );
}
function automationTemplateText(
  fields: AutomationRuntimeFields,
  key: string,
  required = false,
): string {
  if (required && (!Object.hasOwn(fields, key) || fields[key] == null))
    throw new AutomationReferenceError(
      `Required automation reference ${key} is missing`,
    );
  const value = Object.hasOwn(fields, key) ? (fields[key] ?? "") : "";
  if (!isAutomationScalar(value))
    throw new AutomationValueError(
      "Text templates require scalar values; join or stringify the collection first",
    );
  return String(value);
}
export function automationText(
  text: string,
  fields: AutomationRuntimeFields,
): string {
  validateRequiredAutomationReferences(text);
  function* parts() {
    let position = 0;
    for (const match of text.matchAll(automationReferencePattern)) {
      yield text.slice(position, match.index);
      yield automationTemplateText(
        fields,
        automationReferenceKey(match[2]),
        match[1] === "!",
      );
      position = match.index + match[0].length;
    }
    yield text.slice(position);
  }
  return joinAutomationRuntimeText(parts());
}
/** A whole-field reference preserves its typed value; embedded references interpolate text. */
export function automationRuntimeValue(
  value: AutomationValue,
  fields: AutomationRuntimeFields,
): AutomationValue {
  if (typeof value !== "string") {
    if (Array.isArray(value))
      return value.map((item) => automationRuntimeValue(item, fields));
    if (value && typeof value === "object")
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [
          key,
          automationRuntimeValue(item, fields),
        ]),
      );
    return value;
  }
  validateRequiredAutomationReferences(value);
  const exact = [...value.matchAll(automationReferencePattern)][0];
  if (!exact || exact[0] !== value) return automationText(value, fields);
  const key = automationReferenceKey(exact[2]);
  if (exact[1] === "!" && (!Object.hasOwn(fields, key) || fields[key] == null))
    throw new AutomationReferenceError(
      `Required automation reference ${key} is missing`,
    );
  return Object.hasOwn(fields, key) ? (fields[key] ?? null) : null;
}
export function automationValue(
  value: AutomationScalar,
  fields: AutomationRuntimeFields,
): AutomationScalar {
  const resolved = automationRuntimeValue(value, fields);
  if (!isAutomationScalar(resolved))
    throw new AutomationValueError(
      "This operation requires a scalar value; select an item or stringify the collection first",
    );
  return resolved;
}
export function resolveAutomationStep<T>(
  value: T,
  fields: AutomationRuntimeFields,
): T {
  if (typeof value === "string") return automationText(value, fields) as T;
  if (Array.isArray(value))
    return value.map((item) => resolveAutomationStep(item, fields)) as T;
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        resolveAutomationStep(item, fields),
      ]),
    ) as T;
  return value;
}
/** Exhaustive editor defaults; a new trigger variant must choose its own initial state. */
export function newAutomationTrigger(
  type: AutomationDefinition["triggers"][number]["type"],
): AutomationDefinition["triggers"][number] {
  return automationTriggerCatalog[type].create();
}
export function newAutomation(id: string): AutomationDefinition {
  return {
    id,
    name: "New automation",
    queue: "default",
    triggers: [{ type: "manual" }],
    conditions: [],
    cooldownSeconds: 0,
    userCooldownSeconds: 0,
    steps: [{ type: "chat", provider: "twitch", text: "Thanks, {{name}}!" }],
  };
}

export function automationStepSummary(step: AutomationPlanStep): string {
  switch (step.type) {
    case "obs": {
      const op = step.operation;
      switch (op.type) {
        case "audio-track":
          return `${op.state} track ${op.track} on ${op.name}`;
        case "audio-balance":
          return `Set ${op.name} audio balance to ${op.balance}`;
        case "audio-sync":
          return `Set ${op.name} audio sync to ${op.milliseconds} ms`;
        case "studio-mode":
          return `${op.enabled ? "Enable" : "Disable"} studio mode`;
        case "browser-refresh":
          return `Refresh ${op.name} browser source`;
        case "input-text":
          return `Set ${op.name} text`;
        case "input-url":
          return `Set ${op.name} browser URL`;
        case "input-file":
          return `Set ${op.name} file`;
        case "transform":
          return `Transform ${op.name}`;
        case "random-source-visible":
          return op.target.type === "scene"
            ? `Show a random hidden source in ${op.target.scene}`
            : `Show a random hidden source in ${op.target.group}`;
        case "random-filter-state":
          return `${op.state === "toggle" ? "Toggle" : op.state === "enabled" ? "Enable" : "Disable"} a random filter on ${op.target.type === "scene" ? op.target.scene : op.target.name}`;
        case "filter-state":
          return `${op.state === "toggle" ? "Toggle" : op.state === "enabled" ? "Enable" : "Disable"} filter ${op.filter} on ${op.target.type === "scene" ? op.target.scene : op.target.name}`;
        case "hide-filters":
          return `Disable filters on ${op.target.type === "scene" ? op.target.scene : op.target.name}`;
        case "hide-sources":
          return op.target.type === "scene"
            ? "Hide scene sources"
            : "Hide group sources";
        case "screenshot":
          return "Save screenshot";
        case "color-source":
          return `Set ${op.name} color ${op.color.mode === "random" ? "randomly" : op.color.rgba}`;
        case "flip":
          return `Flip ${op.name} ${op.axis}`;
        case "rotate":
          return `${op.mode === "relative" ? "Rotate" : "Set rotation of"} ${op.name} ${op.mode === "relative" ? "by" : "to"} ${op.degrees}°`;
        case "replay":
          return `${op.action} replay buffer`;
        case "scene":
          return `Switch scene to ${op.name}`;
        case "mute":
          return `${op.value === "toggle" ? "Toggle mute on" : op.value ? "Mute" : "Unmute"} ${op.name}`;
        case "volume":
          return `Set ${op.name} volume to ${Math.round(op.value * 100)}%`;
        case "record":
          return op.value ? "Start recording" : "Stop recording";
        case "record-chapter":
          return `Create recording chapter ${op.chapterName}`;
        case "stream-state":
          return op.streaming ? "Start broadcast" : "Stop broadcast";
        case "record-pause":
          return op.paused ? "Pause recording" : "Resume recording";
        case "source":
          return `${op.visible === "toggle" ? "Toggle visibility of" : op.visible ? "Show" : "Hide"} ${op.name} in ${op.scene}`;
        case "filter":
          return `${op.enabled ? "Enable" : "Disable"} ${op.filter} on ${op.name}`;
        case "media":
          return `${op.action} ${op.name}`;
        default:
          return unreachable(op);
      }
    }
    case "chat":
      return `${step.replyToMessageId !== undefined ? "Reply" : "Send"} on ${step.provider}: ${step.text}`;
    case "alert":
      return `Show alert ${step.layerId}`;
    case "delay":
      return `Wait ${step.milliseconds} ms`;
    case "value":
      return `${step.operation} ${step.scope}.${step.key}`;
    case "call":
      return `Inline · ${step.automationId}`;
    case "enqueue":
      return `Queue · ${step.automationId} · ${step.completion.type === "wait" ? "Wait for completion" : "Continue immediately"}`;
    case "condition":
      return `Check ${step.condition.field}`;
    case "elgato":
      return elgatoActionCatalog[step.operation.type].label;
    case "core-control":
      return step.operation.type;
    case "core-desktop": {
      const op = step.operation;
      if ("path" in op) return `${op.type} ${op.path}`;
      switch (op.type) {
        case "watch":
          return `Watch ${op.configuration.path}`;
        case "program":
          return `Run program ${op.executable}`;
        case "keyboard-press":
          return `Press ${[...op.modifiers, op.key].join("+")}`;
        case "udp":
          return `Send UDP to ${op.host}:${op.port}`;
        case "websocket-configure":
          return op.configuration.kind === "server"
            ? `Listen on WebSocket port ${op.configuration.port}`
            : `Connect to WebSocket ${op.configuration.url}`;
        default:
          return op.type;
      }
    }
    case "core":
      if (isConnectorOperation(step.operation))
        return (
          automationRoots[connectorProvider(step.operation.type)].label +
          " · " +
          connectorCatalog[step.operation.type].label
        );
      switch (step.operation.type) {
        case "app-sound-play":
          return (
            "Play sound · " +
            step.operation.appId +
            " · " +
            step.operation.sound
          );
        case "app-image-open":
        case "app-image-discord":
          return (
            step.operation.type +
            " · " +
            step.operation.appId +
            " · " +
            step.operation.media
          );
        case "app-file-processes":
        case "app-file-list":
        case "app-file-read":
        case "app-file-write":
        case "app-image-resize":
          return (
            step.operation.type +
            " · " +
            step.operation.appId +
            " · " +
            step.operation.directory +
            ("name" in step.operation ? " · " + step.operation.name : "")
          );
        case "community-request":
          return `Use ${step.operation.appId} request ${step.operation.requestId}`;
        case "app-whisper-session":
          return (
            "Twitch lobby · " +
            step.operation.state +
            " · " +
            step.operation.appId
          );
        case "app-whisper-code":
          return (
            "Whisper saved code to the !join viewer · " + step.operation.appId
          );
        case "community-settings":
          return `Read public settings for ${step.operation.appId}`;
        case "community-action":
          return (
            `Queue ${step.operation.appId} action · ${step.operation.slot}` +
            (step.operation.cooldown
              ? ` · ${step.operation.cooldown.group} cooldown on ${step.operation.cooldown.consume}`
              : "")
          );
        case "community-timer":
          return `Set ${step.operation.appId} timer · ${step.operation.slot} · ${step.operation.state}`;
        case "emote-catalog":
          return (
            "Read " +
            step.operation.platform +
            " channel emotes · " +
            step.operation.catalog
          );
        case "audience-stats":
          return (
            "Read viewer statistics · " +
            step.operation.platform +
            " · " +
            step.operation.accountId
          );
        case "audience-history":
          return (
            "Read viewer stream history · " +
            step.operation.platform +
            " · " +
            step.operation.accountId
          );
        case "currency-get":
          return (
            "Read plugin balance · " +
            step.operation.platform +
            " · " +
            step.operation.accountId
          );
        case "currency-spend":
          return (
            "Spend plugin currency · " +
            step.operation.platform +
            " · " +
            step.operation.accountId
          );
        case "broadcast-snapshot":
          return "Read " + step.operation.platform + " broadcast state";
        case "chat-retained":
          return "Check retained chat messages";
        case "delete-message":
          return (
            "Delete one authenticated " +
            step.operation.platform +
            " message · account " +
            step.operation.accountId +
            " · channel " +
            step.operation.channelId
          );
        case "audience-query":
          return (
            "Observe " +
            step.operation.source +
            " on " +
            step.operation.platform +
            " account " +
            step.operation.accountId
          );
        case "view-query":
          return (
            "Read published view · " +
            step.operation.appId +
            " · " +
            step.operation.slot
          );
        case "viewer-batch":
        case "viewer-query":
        case "viewer-delete":
          return (
            step.operation.type +
            " " +
            step.operation.platform +
            " account " +
            step.operation.accountId +
            " · " +
            step.operation.population +
            (step.operation.userIds
              ? " · IDs " + step.operation.userIds.join(", ")
              : "") +
            (step.operation.type === "viewer-batch"
              ? " · " +
                step.operation.mode +
                " · " +
                step.operation.command +
                " " +
                step.operation.jobId
              : "") +
            " · key " +
            JSON.stringify(step.operation.key) +
            (step.operation.type === "viewer-query" &&
            step.operation.includeAliases
              ? " · previous viewer names"
              : "")
          );
        case "collection-transaction":
          return (
            "Reserve " +
            step.operation.definition +
            " points for " +
            step.operation.appId +
            " with " +
            step.operation.collection +
            " changes and a job in " +
            step.operation.namespace
          );
        case "collection-batch":
          return (
            step.operation.command +
            " " +
            step.operation.mode +
            " on " +
            step.operation.collection
          );
        case "collection-query":
        case "collection-get":
        case "collection-list":
        case "collection-mutate":
          return `${step.operation.type} ${step.operation.collection}`;
        case "job-list":
        case "job-schedule":
        case "job-cancel":
          return `${step.operation.type} ${step.operation.namespace}`;
        case "clear-temporary":
          return `Clear temporary ${step.operation.scope}`;
        case "emit-event":
          return `Emit custom event ${step.operation.name}`;
        case "user-in-group":
          return (
            "Check " +
            step.operation.platform +
            " membership in " +
            (step.operation.groupName || "any group")
          );
        case "user-group-members":
          return `List local group ${step.operation.groupName}`;
      }
    case "points":
      return `${step.operation.type} points`;
    case "quote":
      return `${step.operation.type} quote`;
    case "midi":
      return `MIDI ${step.message.kind} ${"data" in step.message ? step.message.data.join(" ") : step.message.number}`;
    case "audio":
      return {
        sound: "Play sound",
        speech: "Speak text",
        voices: "List speech voices",
        "speech-stop": "Stop named speech",
        "sound-file": "Play sound file",
        "sound-folder": "Play random sound from folder",
        stop: "Stop named sound",
        "stop-all": "Stop all sounds",
      }[step.operation.type];
    case "streamlabs-wheel":
      return "Spin Streamlabs wheel";
    case "discord":
      return step.forumAction === "create"
        ? "Create Discord forum post"
        : step.forumAction === "edit"
          ? "Edit Discord forum message"
          : "Send Discord webhook message";
    case "http":
      return `${step.request.method} ${step.request.url}`;
    case "platform":
      switch (step.operation.type) {
        case "description":
          return "Set YouTube description";
        case "category":
          return step.operation.provider === "twitch"
            ? `Set Twitch category ${step.operation.categoryName ?? step.operation.categoryId}`
            : `${step.operation.type} on ${step.operation.provider}`;
        case "title":
          return step.operation.provider === "twitch"
            ? "Set twitch stream title"
            : `${step.operation.type} on ${step.operation.provider}`;
        case "title-description":
          return "Set YouTube title and description";
        case "suspicious-status":
          return `Set Twitch suspicious status ${step.operation.status} for ${step.operation.userLogin ?? step.operation.userId}`;
        case "role-update":
          return `${step.operation.action === "add" ? "Add" : "Remove"} Twitch ${step.operation.role} ${step.operation.userLogin ?? step.operation.userId}`;
        case "moderate":
          return `${step.operation.action} ${step.operation.userLogin !== undefined ? step.operation.userLogin : step.operation.userId} on ${step.operation.provider}`;
        case "warn":
          return `Warn Twitch user ${step.operation.userLogin}`;
        case "raid-start":
          return `Start Twitch raid to ${step.operation.userLogin ?? step.operation.userId}`;
        case "raid-cancel":
          return "Cancel pending Twitch raid";
        case "shoutout":
          return `Send Twitch shoutout to ${step.operation.userLogin ?? step.operation.userId}`;
        case "prediction-resolve-latest":
          return "Resolve latest Twitch prediction";
        case "prediction-end-active":
          return `${step.operation.status === "locked" ? "Lock" : "Cancel"} active Twitch prediction`;
        case "poll-end-active":
          return step.operation.status === "archived"
            ? "Archive active Twitch poll"
            : "Terminate active Twitch poll";
        case "reward-max-per-stream":
        case "reward-max-per-user-per-stream":
          return `${step.operation.mode === "set" ? "Set" : "Add to"} Twitch reward ${step.operation.type === "reward-max-per-stream" ? "stream" : "user stream"} limit ${step.operation.redeems}`;
        case "reward-update-details":
          return `${step.operation.resolution.mode === "reset" ? "Reset captured settings for" : step.operation.resolution.mode === "settings" ? "Configure all settings for" : "Update title, prompt and cost for"} Twitch reward ${step.operation.rewardId}`;
        case "reward-create":
          return `Create ${step.operation.provider} reward ${step.operation.title || "(untitled)"}`;
        case "reward-duplicate":
          return `Duplicate Twitch reward ${step.operation.rewardId} as ${step.operation.title || "(untitled)"}`;
        case "reward-delete":
          return `Delete Twitch reward ${step.operation.rewardId}`;
        case "reward-title":
        case "reward-prompt":
          return `${step.operation.resolution.mode === "reset" ? "Reset" : "Set"} Twitch reward ${step.operation.rewardId} ${step.operation.type === "reward-title" ? "title" : "prompt"}`;
        case "reward-cooldown":
          return `Set Twitch reward ${step.operation.rewardId} cooldown ${step.operation.mode} ${step.operation.seconds}`;
        case "reward-cost":
          return `Set Twitch reward ${step.operation.rewardId} cost ${step.operation.operator} ${step.operation.cost}`;
        case "power-up-list":
          return step.operation.powerUpId
            ? `Get Twitch power-up ${step.operation.powerUpId}`
            : "List Twitch custom power-ups";
        case "power-up-create":
          return `Create Twitch power-up ${step.operation.title} (${step.operation.bits} Bits)`;
        case "power-up-update":
          return `Update Twitch power-up ${step.operation.powerUpId}`;
        case "power-up-enabled":
        case "power-up-paused":
          return `Set Twitch power-up ${step.operation.powerUpId} ${step.operation.state}`;
        case "power-up-group-enabled":
        case "power-up-group-paused":
          return `Set Twitch power-up group ${step.operation.group.type === "name" ? step.operation.group.name : step.operation.group.id} ${step.operation.state}`;
        case "power-up-counter-reset":
          return `Reset local power-up total for ${step.operation.powerUpId}`;
        case "power-up-user-counters-reset":
          return `Reset local viewer counts for power-up ${step.operation.powerUpId}`;
        case "reward-counter-get":
          return `Read Twitch reward count for ${step.operation.rewardId}${step.operation.userId !== undefined ? " by " + step.operation.userId : ""}`;
        case "reward-viewers-list":
          return `List Twitch viewers for ${step.operation.rewardId}`;
        case "reward-viewer-reset":
          return `Reset Twitch viewer ${step.operation.userId} for ${step.operation.rewardId ?? "all rewards"}`;
        case "reward-counter-reset":
          return `Reset local reward total for ${step.operation.rewardId}`;
        case "reward-user-counters-reset":
          return `Reset local viewer counts for ${step.operation.rewardId}`;
        case "reward-color":
          return `Set Twitch reward ${step.operation.rewardId} color ${step.operation.color.type === "random" ? "random" : step.operation.color.value}`;
        case "reward-configure":
          if (step.operation.provider === "kick")
            return `Configure Kick reward ${step.operation.rewardId}`;
          return `Configure ${step.operation.configured.length} rewards${step.operation.disableUnconfigured ? " and disable unconfigured rewards" : ""}`;
        case "reward-group-enabled":
        case "reward-group-paused":
          return `${step.operation.state} reward group ${step.operation.group.type === "name" ? step.operation.group.name : step.operation.group.id}`;
        case "reward-enabled":
          return `Set Twitch reward ${step.operation.rewardId} ${step.operation.state}`;
        case "reward-paused":
          return `Set Twitch reward ${step.operation.rewardId} ${step.operation.state}`;
        case "reward-redemption":
          return step.operation.provider === "twitch"
            ? `${step.operation.status === "fulfilled" ? "Fulfill" : "Cancel and refund"} Twitch redemption ${step.operation.redemptionId} for reward ${step.operation.rewardId}`
            : `${step.operation.type} on ${step.operation.provider}`;
        case "reward-get-info":
          return `Get ${step.operation.provider === "kick" ? "Kick" : "Twitch"} reward info ${step.operation.rewardId}`;
        case "prediction-get-active":
          return "Get active Twitch prediction";
        case "user-group-add":
          return `Add ${"userId" in step.operation ? step.operation.userId : step.operation.userLogin} to local group ${step.operation.groupName}`;
        case "user-group-remove":
          return `Remove ${"userId" in step.operation ? step.operation.userId : step.operation.userLogin} from local group ${step.operation.groupName}`;
        case "user-group-contains":
          return `Check ${"userId" in step.operation ? step.operation.userId : step.operation.userLogin} in local group ${step.operation.groupName}`;
        case "chat-announcement":
          return "Send Twitch announcement";
        case "chat-pin-get":
          return "Get current Twitch pin";
        case "chat-pin":
          return `Pin Twitch message ${step.operation.messageId}`;
        case "chat-pin-update":
          return "Update current Twitch pin duration";
        case "chat-pin-remove":
          return "Remove current Twitch pin";
        case "present-user-get":
          if (step.operation.userLogin !== undefined)
            return `Check Twitch presence for ${step.operation.userLogin}`;
          return `Get Twitch present user at index ${step.operation.index}`;
        case "random-users-get":
          return `Select ${step.operation.count} random ${step.operation.provider === "kick" ? "Kick" : "Twitch"} users`;
        case "broadcaster-info-get":
          return `Get ${step.operation.provider === "youtube" ? "YouTube" : step.operation.provider === "kick" ? "Kick" : "Twitch"} broadcaster information`;
        case "user-info-get":
          return `Get ${step.operation.provider === "kick" ? "Kick" : "Twitch"} user information for ${step.operation.userId ?? step.operation.userLogin}`;
        case "actor-get":
          return `Read ${step.operation.provider} ${step.operation.role} identity`;
        case "actor-control":
          return `${step.operation.provider} ${step.operation.action} as ${step.operation.role} ${step.operation.actorId}`;
        case "viewer-resolve":
          return `Resolve ${step.operation.provider} viewer ID from ${step.operation.value}`;
        case "twitch-roster-list":
          return step.operation.role === "vip"
            ? "List Twitch VIPs"
            : "List Twitch moderators";
        case "reward-list":
          return `List ${step.operation.provider === "kick" ? "Kick" : "Twitch"} channel rewards`;
        case "youtube-broadcast-update":
          return `Update YouTube broadcast ${step.operation.broadcastId}`;
        case "youtube-broadcasts-list":
          return "List monitored YouTube broadcasts";
        case "guest-star-session-create":
          return "Create Twitch Guest Star session";
        case "guest-star-session-end":
          return "End the captured Twitch Guest Star session";
        case "guest-star-invite-send":
          return `Invite ${step.operation.userLogin} to Guest Star`;
        case "guest-star-invite-delete":
          return `Delete Guest Star invite for ${step.operation.userLogin}`;
        case "guest-star-slot-delete":
          return `Delete Guest Star slot ${step.operation.slot} for ${step.operation.userLogin}`;
        case "guest-star-slot-update":
          return `Update Guest Star slot ${step.operation.sourceSlot}${step.operation.destinationSlot === undefined ? " with destination unspecified" : ` to ${step.operation.destinationSlot}`}`;
        case "guest-star-slot-settings-update":
          return `Update media settings for Guest Star slot ${step.operation.slot}`;
        case "guest-star-settings-update":
          return "Update Twitch Guest Star channel settings";
        case "guest-star-settings-get":
          return "Get Twitch Guest Star settings";
        case "guest-star-session-get":
          return "Get current Twitch Guest Star session";
        case "guest-star-invites-get":
          return "Get current Twitch Guest Star invites";
        case "guest-star-slot-assign":
          return `Assign ${step.operation.userLogin} to Guest Star slot ${step.operation.slot}`;
        case "team-info-get":
          return `Get Twitch teams for ${step.operation.userLogin ?? step.operation.userId ?? "connected broadcaster"}`;
        case "follow-age-get":
          return `Get Twitch follow age for ${step.operation.userLogin ?? step.operation.userId}`;
        case "chat-clear":
          return "Clear all messages in Twitch chat";
        case "tag-set":
          return "Set Twitch channel tags";
        case "tag-clear":
          return "Clear Twitch channel tags";
        case "tag-add":
          return `Add Twitch tag ${step.operation.tag}`;
        case "tag-remove":
          return `Remove Twitch tag ${step.operation.tag}`;
        case "clip-download-urls-get":
          return "Get Twitch clip download URLs";
        case "stream-marker-create":
          return "Create Twitch stream marker";
        case "branded-content":
          return `Set Twitch branded content ${step.operation.state}`;
        case "subscriber-count-get":
          return "Get Twitch subscriber count";
        case "latest-follower-get":
          return "Get latest Twitch follower";
        case "latest-subscriber-get":
          return "Get latest observed Twitch subscriber";
        case "sub-counter-get":
          return "Get local Twitch sub counter";
        case "sub-counter-set":
          return `Set local Twitch sub counter to ${step.operation.count}`;
        case "follower-count-get":
          return "Get Twitch follower count";
        case "twitch-channel-get":
          return "Get Twitch channel category and language";
        case "twitch-streams-get":
          return step.operation.by === "game"
            ? "Find live Twitch streams by category"
            : "Get live Twitch stream by user";
        case "followed-streams-get":
          return "Get followed Twitch streams";
        case "twitch-videos-get":
          return "Get Twitch videos";
        case "twitch-followers-get":
          return "Get Twitch followers";
        case "twitch-blocked-terms-get":
          return "Get Twitch blocked terms";
        case "twitch-ban-status-get":
          return "Get Twitch ban status";
        case "twitch-chat-settings-get":
          return "Get Twitch chat settings";
        case "twitch-automod-decide":
          return "Decide held AutoMod message";
        case "twitch-blocked-term-add":
          return "Add Twitch blocked term";
        case "twitch-blocked-term-remove":
          return "Remove Twitch blocked term";
        case "twitch-whisper-send":
          return "Send a Twitch whisper";
        case "twitch-bot-identity-get":
          return "Get connected Twitch bot";
        case "twitch-category-get":
          return `Get Twitch category by ${step.operation.by === "id" ? "ID" : "name"} · ${step.operation.query}`;
        case "clips-get":
          return "Get Twitch clips";
        case "viewer-count-get":
          return "Get Twitch viewer count";
        case "charity-get-active":
          return "Get active Twitch charity campaign";
        case "poll-get-active":
          return "Get active Twitch poll";
        case "shield-mode-get":
          return "Get Twitch Shield Mode status";
        case "shield-mode-update":
          return `Set Twitch Shield Mode ${step.operation.mode}`;
        case "ad-schedule":
          return "Get Twitch ad schedule";
        case "preroll-free-time":
          return "Get Twitch pre-roll free time";
        case "commercial":
          return `Request ${step.operation.duration}-second Twitch commercial`;
        case "ad-snooze":
          return "Snooze next Twitch ad by five minutes";
        default:
          return `${step.operation.type} on ${step.operation.provider}`;
      }
    case "signal":
      return step.operation.type === "emit"
        ? `Emit ${step.operation.name}`
        : `Wait for ${step.operation.name}`;
    case "foreach":
      return `For each ${step.collection}`;
    case "foreach-enter":
      return `Read collection ${step.collection}`;
    case "foreach-item":
      return `Collection item ${step.index + 1}`;
    case "foreach-exit":
      return "Finish collection";
    case "try":
    case "try-enter":
      return "Try";
    case "catch":
      return step.outcome === "failure" ? "On failure" : "On unknown outcome";
    case "try-exit":
      return "Finish guarded steps";
    case "while":
      return `While ${step.condition.field} (max ${step.maxIterations})`;
    case "while-limit":
      return `Check ${step.maxIterations}-iteration limit`;
    case "break":
      return "Break loop";
    case "continue":
      return "Continue loop";
    case "script":
      return "TypeScript action";
    case "log":
      return `Log ${step.message}`;
    case "obs-request":
      return `Production ${step.request.requestType}`;
    case "first-words-reset":
      return `Reset ${step.provider} First Words history`;
    case "obs-read":
      return `Read production ${step.operation.type.replaceAll("-", " ")}`;
    case "calculate":
      return `Calculate local.${step.key}`;
    case "repeat":
      return `Repeat ${step.count} times`;
    case "switch":
      return `Switch ${step.field}`;
    case "case":
      return `Case ${String(step.value)}`;
    case "default":
      return "Default";
    case "random":
      return "Choose randomly";
    case "choice":
      return `Choice (weight ${step.weight})`;
    case "switch-jump":
      return `Switch ${step.field}`;
    case "random-jump":
      return "Choose randomly";
    case "if":
      return `If ${step.condition.field}`;
    case "else":
      return "Else";
    case "end":
      return "End block";
    case "jump":
      return step.condition
        ? `If ${step.condition.field}`
        : "Continue after branch";
    case "scope-enter":
      return "Enter reusable action";
    case "scope-exit":
      return "Return from reusable action";
    case "stop":
      return "Stop";
    default:
      return unreachable(step);
  }
}
