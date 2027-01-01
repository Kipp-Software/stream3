import type { AutomationRuntimeFields } from "../automation-value";
import { obsPublicAutomationEvents } from "../../obs/obs-public-events";
import { defineCatalog } from "../automation-catalog-core";
import {
  defineFieldEvent,
  defineSchemaEvent,
  eventField,
  nullableEventField,
} from "../automation-event-fields";
import { obsOutputStateFields } from "./shared-fields";
import { obsConnectionFields } from "../../obs/obs-lifecycle-events";
import { ObsProtocolFieldsSchema } from "../../obs/obs-protocol-events";
export const obsAutomationEvents = defineCatalog({
  ...obsPublicAutomationEvents,
  "obs:obs.protocol": defineSchemaEvent({
    exampleFor: ({ trigger }) => ({
      protocol_event: trigger.obsEventName ?? "SceneListChanged",
      protocol_data:
        !trigger.obsEventName || trigger.obsEventName === "SceneListChanged"
          ? { scenes: [{ sceneIndex: 0, sceneName: "Main" }] }
          : ({} as AutomationRuntimeFields),
    }),
    source: "obs",
    event: "obs.protocol",
    visibility: "restricted",
    delivery: "durable",
    payload: ObsProtocolFieldsSchema,
    example: {
      protocol_event: "SceneListChanged",
      protocol_data: { scenes: [{ sceneIndex: 0, sceneName: "Main" }] },
    },
    labels: {
      obs_connection_id: "Production connection ID",
      obs_connection_name: "Production connection name",
      obs_studio_version: "Engine version",
      engine_protocol_version: "Control protocol version",
      protocol_event: "Protocol event",
      protocol_data: "Event data",
    },
    presets: [
      {
        placement: { root: "obs", group: "scenes" },
        key: "obs.protocol",
        label: "Protocol event",
        event: "obs.protocol",
        source: "obs",
        obsEventName: "SceneListChanged",
      },
    ],
  }),

  "obs:obs.connected": defineFieldEvent({
    source: "obs",
    event: "obs.connected",
    visibility: "public",
    delivery: "durable",
    fields: obsConnectionFields,
    presets: [
      {
        placement: { root: "obs", group: "scenes" },
        key: "obs.connected",
        label: "Connected",
        event: "obs.connected",
        source: "obs",
      },
    ],
  }),
  "obs:obs.disconnected": defineFieldEvent({
    source: "obs",
    event: "obs.disconnected",
    visibility: "public",
    delivery: "durable",
    fields: obsConnectionFields,
    presets: [
      {
        placement: { root: "obs", group: "scenes" },
        key: "obs.disconnected",
        label: "Disconnected",
        event: "obs.disconnected",
        source: "obs",
      },
    ],
  }),
  "obs:obs.scene": defineFieldEvent({
    source: "obs",
    event: "obs.scene",
    visibility: "public",
    delivery: "durable",
    fields: {
      ...obsConnectionFields,
      scene: eventField("string", "Scene", "Main"),
      previous_scene: nullableEventField(
        "string",
        "Previous scene",
        "Starting soon",
      ),
      scene_uuid: eventField("string", "Scene UUID"),
      previous_scene_uuid: eventField("string", "Previous scene UUID"),
    },
    presets: [
      {
        placement: { root: "obs", group: "scenes" },
        key: "obs.scene",
        label: "Scene changed",
        event: "obs.scene",
        source: "obs",
      },
    ],
  }),
  "obs:obs.stream": defineFieldEvent({
    source: "obs",
    event: "obs.stream",
    visibility: "public",
    delivery: "durable",
    fields: { ...obsConnectionFields, ...obsOutputStateFields },
    presets: [
      {
        placement: { root: "obs", group: "outputs" },
        key: "obs.stream",
        label: "Streaming changed",
        event: "obs.stream",
        source: "obs",
      },
    ],
  }),
  "obs:obs.record": defineFieldEvent({
    source: "obs",
    event: "obs.record",
    visibility: "public",
    delivery: "durable",
    fields: {
      ...obsConnectionFields,
      ...obsOutputStateFields,
      output_path: nullableEventField("string", "Recording path", null),
    },
    presets: [
      {
        placement: { root: "obs", group: "outputs" },
        key: "obs.record",
        label: "Recording changed",
        event: "obs.record",
        source: "obs",
      },
    ],
  }),
  "obs:obs.replay": defineFieldEvent({
    source: "obs",
    event: "obs.replay",
    visibility: "public",
    delivery: "durable",
    fields: {
      ...obsConnectionFields,
      state: eventField("string", "state"),
      active: eventField("boolean", "active"),
      output_path: eventField("string", "output_path"),
    },
    presets: [
      {
        placement: { root: "obs", group: "outputs" },
        key: "obs.replay",
        label: "Replay buffer",
        event: "obs.replay",
        source: "obs",
      },
    ],
  }),
  "obs:obs.media": defineFieldEvent({
    source: "obs",
    event: "obs.media",
    visibility: "public",
    delivery: "durable",
    fields: {
      ...obsConnectionFields,
      name: eventField("string", "name"),
      state: eventField("string", "state"),
    },
    presets: [
      {
        placement: { root: "obs", group: "scenes" },
        key: "obs.media",
        label: "Media playback",
        event: "obs.media",
        source: "obs",
      },
    ],
  }),
});
