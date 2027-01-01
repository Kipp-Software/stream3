import * as Schema from "effect/Schema";
import { defineIntegration } from "../automation-integration";
import { defineSchemaEvent } from "../automation-event-fields";
import { AutomationValueSchema } from "../automation-value";
const event = (name: string, label: string) =>
  defineSchemaEvent({
    source: "elgato",
    event: `studio.${name}`,
    visibility: "restricted",
    delivery: "durable",
    payload: Schema.Struct({ value: AutomationValueSchema }),
    example: { value: {} },
    presets: [
      {
        placement: { root: "elgato-studio", group: "studio" },
        key: `elgato:studio.${name}`,
        source: "elgato",
        event: `studio.${name}`,
        label,
      },
    ],
  });
export const elgatoStudioAutomationEvents = defineIntegration("elgato", {
  events: {
    "studio.connected": event("connected", "Elgato Studio connected"),
    "studio.disconnected": event("disconnected", "Elgato Studio disconnected"),
    "studio.error": event("error", "Elgato Studio connection error"),
    "studio.level-changed": event(
      "level-changed",
      "Elgato Studio level changed",
    ),
    "studio.preview-fullscreen-changed": event(
      "preview-fullscreen-changed",
      "Elgato Studio fullscreen changed",
    ),
    "studio.preview-volume-changed": event(
      "preview-volume-changed",
      "Elgato Studio preview volume changed",
    ),
    "studio.preview-mute-changed": event(
      "preview-mute-changed",
      "Elgato Studio preview mute changed",
    ),
    "studio.recording-changed": event(
      "recording-changed",
      "Elgato Studio recording changed",
    ),
    "studio.recording-finished": event(
      "recording-finished",
      "Elgato Studio recording finished",
    ),
    "studio.snapshot-taken": event(
      "snapshot-taken",
      "Elgato Studio snapshot taken",
    ),
  },
  operations: {},
}).events;
