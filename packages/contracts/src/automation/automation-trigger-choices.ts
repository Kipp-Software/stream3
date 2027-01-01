import { newAutomationTrigger, type AutomationDefinition } from "./automation";
import type { ApiOutput } from "../infrastructure/protocol";
import type { AutomationPlacement } from "./automation-placement";
import { isTwitchGiftBombPreset } from "../twitch/twitch-notification-events";

type Trigger = AutomationDefinition["triggers"][number];
export type AutomationTriggerChoice = {
  key: string;
  label: string;
  searchText?: string;
  placement: AutomationPlacement;
  create: () => Trigger;
  matches: (trigger: Trigger) => boolean;
};
export function automationTriggerChoices(
  events: ApiOutput<"/api/automations/catalog">["events"],
): AutomationTriggerChoice[] {
  return [
    ...(
      [
        ["manual", "Manual", { root: "automations", group: "run" }],
        ["cron", "Cron schedule", { root: "automations", group: "schedule" }],
        ["timer", "Timer", { root: "automations", group: "schedule" }],
        ["value", "Value changed", { root: "data", group: "variables" }],
      ] as const
    ).map(([type, label, placement]) => ({
      key: type,
      label,
      placement,
      ...(type === "cron" ? { searchText: "timer" } : {}),
      create: () => newAutomationTrigger(type),
      matches: (trigger: Trigger) => trigger.type === type,
    })),
    ...(
      [
        ["connected", "Connected"],
        ["disconnected", "Disconnected"],
        ["scene", "Scene changed"],
        ["stream-started", "Stream started"],
        ["stream-stopped", "Stream stopped"],
        ["record-started", "Recording started"],
        ["record-stopped", "Recording stopped"],
      ] as const
    ).map(([event, label]) => ({
      key: `obs.${event}`,
      label,
      placement: {
        root: "obs",
        group: event === "scene" ? "scenes" : "outputs",
      } as const,
      create: (): Trigger => ({ type: "obs", event }),
      matches: (trigger: Trigger) =>
        trigger.type === "obs" && trigger.event === event,
    })),
    ...(["twitch", "youtube", "kick"] as const).flatMap((provider) =>
      (["command", "exact", "contains", "any", "first"] as const).map(
        (mode) => ({
          key: `chat.${provider}.${mode}`,
          label: {
            command: "Chat command",
            exact: "Exact chat message",
            contains: "Chat message contains",
            any: "Chat message",
            first: "First viewer message",
          }[mode],
          placement: { root: provider, group: "chat" } as const,
          create: (): Trigger => ({
            type: "chat",
            provider,
            mode,
            commands: [],
            permission: "everyone",
          }),
          matches: (trigger: Trigger) =>
            trigger.type === "chat" &&
            trigger.provider === provider &&
            (trigger.mode ?? "command") === mode,
        }),
      ),
    ),
    ...events.map((entry) => ({
      key: `event.${entry.key}`,
      label: entry.label,
      placement: entry.placement,
      create: (): Trigger => ({
        type: "event",
        source: entry.source,
        event: entry.event,
        ...(entry.obsEventName ? { obsEventName: entry.obsEventName } : {}),
        ...(entry.twitchReward ? { twitchReward: entry.twitchReward } : {}),
        ...(entry.twitchPowerUp ? { twitchPowerUp: entry.twitchPowerUp } : {}),
        ...(entry.twitchCharity ? { twitchCharity: entry.twitchCharity } : {}),
        ...(entry.twitchHypeTrain
          ? { twitchHypeTrain: entry.twitchHypeTrain }
          : {}),
        ...(entry.twitchStreamUpdate
          ? { twitchStreamUpdate: entry.twitchStreamUpdate }
          : {}),
        ...(entry.twitchNotification
          ? { twitchNotification: entry.twitchNotification }
          : {}),
        ...(entry.youtubeTimeout
          ? { youtubeTimeout: entry.youtubeTimeout }
          : {}),
      }),
      matches: (trigger: Trigger) =>
        trigger.type === "event" &&
        entry.event === trigger.event &&
        entry.source === trigger.source &&
        entry.twitchReward?.event === trigger.twitchReward?.event &&
        entry.twitchPowerUp?.event === trigger.twitchPowerUp?.event &&
        isTwitchGiftBombPreset(entry.twitchNotification) ===
          isTwitchGiftBombPreset(trigger.twitchNotification) &&
        entry.twitchHypeTrain?.event === trigger.twitchHypeTrain?.event &&
        Boolean(entry.twitchStreamUpdate) ===
          Boolean(trigger.twitchStreamUpdate),
    })),
  ];
}
