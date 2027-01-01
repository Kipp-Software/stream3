import { connectorEvents } from "./automation-events/connectors";
import { hueEvents } from "./automation-events/hue";
import { elgatoStudioAutomationEvents } from "./automation-events/elgato-studio";
import { cameraHubAutomationEvents } from "./automation-events/elgato-camera-hub";
import { waveLinkAutomationEvents } from "./automation-events/elgato-wave-link";
import { controlCenterAutomationEvents } from "./automation-events/elgato-control-center";
import { waveLink3AutomationEvents } from "./automation-events/elgato-wave-link-3";
import { streamDeckEvents } from "./automation-events/elgato-stream-deck";
import { coreWebsocketEvents } from "./automation-events/core-websocket";
import { coreProcessAutomationEvents } from "./automation-events/core-processes";
import { coreInputEvents } from "./automation-events/core-input";
import { coreGroupAutomationEvents } from "./automation-events/core-groups";
import { coreDesktopEvents } from "./automation-events/core-desktop";
import { coreControlEvents } from "./automation-events/core-controls";
import { coreAutomationEvents } from "./automation-events/core";
import * as Schema from "effect/Schema";
import { AutomationRuntimeFieldsSchema } from "./automation-value";
import type { AutomationDefinition, AutomationCondition } from "./automation";
import type {
  AutomationRuntimeFields,
  AutomationValue,
} from "./automation-value";
import type {
  EventExampleContext,
  EventFieldDescriptor,
} from "./automation-event-fields";
import { internalAutomationEvents } from "./automation-events/internal";
import { defineCatalog } from "./automation-catalog-core";
import { accountSignalEvents } from "./automation-events/account-signals";
import { twitchAutomationEvents } from "./automation-events/twitch";
import { kickAutomationEvents } from "./automation-events/kick";
import { obsAutomationEvents } from "./automation-events/obs";
import { audienceAutomationEvents } from "./automation-events/audience";
import { youtubeAutomationEvents } from "./automation-events/youtube";
import { youtubeBroadcastAutomationEvents } from "./automation-events/youtube-broadcasts";
import { youtubeMembershipAutomationEvents } from "./automation-events/youtube-memberships";
import { youtubePollAutomationEvents } from "./automation-events/youtube-polls";
import { youtubeModeAutomationEvents } from "./automation-events/youtube-modes";
import { youtubeModerationAutomationEvents } from "./automation-events/youtube-moderation";
import { youtubeChatMessageAutomationEvents } from "./automation-events/youtube-chat-message";
import { youtubePresenceAutomationEvents } from "./automation-events/youtube-presence";
import { youtubeSubscriberAutomationEvents } from "./automation-events/youtube-subscribers";
import { integrationsAutomationEvents } from "./automation-events/integrations";
import { obsTriggerEvents } from "../obs/obs-lifecycle-events";
/** Closed native catalog; each integration owns its event definitions. */
export const automationEventCatalog = defineCatalog({
  ...elgatoStudioAutomationEvents,
  ...cameraHubAutomationEvents,
  ...waveLinkAutomationEvents,
  ...controlCenterAutomationEvents,
  ...waveLink3AutomationEvents,
  ...streamDeckEvents,
  ...hueEvents,
  ...internalAutomationEvents,
  ...coreAutomationEvents,
  ...coreWebsocketEvents,
  ...coreProcessAutomationEvents,
  ...coreInputEvents,
  ...coreGroupAutomationEvents,
  ...coreDesktopEvents,
  ...coreControlEvents,
  ...accountSignalEvents,
  ...twitchAutomationEvents,
  ...kickAutomationEvents,
  ...obsAutomationEvents,
  ...audienceAutomationEvents,
  ...youtubeAutomationEvents,
  ...youtubeBroadcastAutomationEvents,
  ...youtubeMembershipAutomationEvents,
  ...youtubePollAutomationEvents,
  ...youtubeModeAutomationEvents,
  ...youtubeModerationAutomationEvents,
  ...youtubeChatMessageAutomationEvents,
  ...youtubePresenceAutomationEvents,
  ...youtubeSubscriberAutomationEvents,
  ...integrationsAutomationEvents,
  ...connectorEvents,
});
export type NativeAutomationEventName<Source extends string> = {
  [
    K in keyof typeof automationEventCatalog
  ]: K extends `${Source}:${infer Name}` ? Name : never;
}[keyof typeof automationEventCatalog];

/** Specialized lifecycle triggers share the event schema and supply completed-state examples. */
export function automationObsTriggerFields(
  event: keyof typeof obsTriggerEvents,
) {
  const examples: Record<string, string | boolean> = event.endsWith("started")
    ? { state: "started", active: true }
    : event.endsWith("stopped")
      ? { state: "stopped", active: false }
      : {};
  return Object.entries(
    automationEventCatalog[`obs:${obsTriggerEvents[event]}`].fields,
  ).map(([name, field]) => ({
    ...field,
    name,
    example: examples[name] ?? field.example,
  }));
}

export function automationObsTriggerTarget(
  trigger: AutomationDefinition["triggers"][number] | undefined,
) {
  if (trigger?.type === "obs") return trigger.connectionId;
  if (trigger?.type === "event" && trigger.source === "obs")
    return trigger.obsConnectionId;
}

/** Catalog-owned complete examples avoid inventing absent optional schema fields.
 * Supplied fields cover custom integrations and non-event trigger kinds. */
export function automationTriggerExample(
  trigger: AutomationDefinition["triggers"][number] | undefined,
  conditions: readonly AutomationCondition[],
  fields: readonly (Pick<EventFieldDescriptor, "type" | "example"> & {
    name: string;
  })[],
): AutomationRuntimeFields {
  const obsConnectionId = automationObsTriggerTarget(trigger);
  const connectionFields: AutomationRuntimeFields =
    obsConnectionId === undefined
      ? {}
      : {
          obs_connection_id: obsConnectionId,
          obs_connection_name: "OBS Studio",
        };
  if (trigger?.type === "event") {
    if (trigger.customEvent) {
      const example = {
        string: "sample",
        number: 1,
        boolean: true,
        null: null,
        list: [],
        object: {},
      };
      return {
        name: trigger.customEvent.name,
        ...Object.fromEntries(
          Object.entries(trigger.customEvent.fields).map(([key, kind]) => [
            key,
            example[kind],
          ]),
        ),
      };
    }
    const catalog: Readonly<
      Record<
        string,
        {
          fields: unknown;
          example?: unknown;
          exampleFor?: (context: EventExampleContext) => unknown;
        }
      >
    > = automationEventCatalog;
    const entry =
      catalog[`${trigger.source || "*"}:${trigger.event}`] ??
      catalog[`*:${trigger.event}`];
    const example =
      entry?.exampleFor?.({ trigger, conditions }) ?? entry?.example;
    if (example !== undefined)
      return {
        ...Schema.decodeUnknownSync(AutomationRuntimeFieldsSchema)(
          structuredClone(example),
        ),
        ...connectionFields,
      };
  }
  const defaults = {
    string: "",
    number: 0,
    boolean: false,
    array: [],
    object: {},
  } satisfies Record<EventFieldDescriptor["type"], AutomationValue>;
  return {
    ...Object.fromEntries(
      fields
        .filter(
          (field) => trigger?.type !== "obs" || field.example !== undefined,
        )
        .map((field) => [
          field.name,
          structuredClone(
            field.example === undefined ? defaults[field.type] : field.example,
          ),
        ]),
    ),
    ...connectionFields,
  };
}
