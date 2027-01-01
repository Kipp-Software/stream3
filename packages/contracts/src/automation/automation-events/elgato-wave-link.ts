import * as Schema from "effect/Schema";
import { defineIntegration } from "../automation-integration";
import { defineSchemaEvent } from "../automation-event-fields";
import { AutomationValueSchema } from "../automation-value";
const event = (name: string, label: string) =>
  defineSchemaEvent({
    source: "elgato",
    event: `wave-link.${name}`,
    visibility: "restricted",
    delivery: "durable",
    payload: Schema.Struct({
      identifier: Schema.String,
      mixerId: Schema.String,
      value: AutomationValueSchema,
    }),
    example: {
      identifier: "input",
      mixerId: "com.elgato.mix.local",
      value: 50,
    },
    presets: [
      {
        placement: { root: "elgato-wave-link", group: "wave" },
        key: `elgato:wave-link.${name}`,
        source: "elgato",
        event: `wave-link.${name}`,
        label,
      },
    ],
  });
export const waveLinkAutomationEvents = defineIntegration("elgato", {
  events: {
    "wave-link.connected": event("connected", "Wave Link connected"),
    "wave-link.disconnected": event("disconnected", "Wave Link disconnected"),
    "wave-link.error": event("error", "Wave Link connection error"),
    "wave-link.filter-added": event("filter-added", "Wave Link filter added"),
    "wave-link.filter-deleted": event(
      "filter-deleted",
      "Wave Link filter deleted",
    ),
    "wave-link.filter-changed": event(
      "filter-changed",
      "Wave Link filter changed",
    ),
    "wave-link.filter-bypass-changed": event(
      "filter-bypass-changed",
      "Wave Link filter bypass changed",
    ),
    "wave-link.input-level-changed": event(
      "input-level-changed",
      "Wave Link input level changed",
    ),
    "wave-link.input-mute-changed": event(
      "input-mute-changed",
      "Wave Link input mute changed",
    ),
    "wave-link.input-name-changed": event(
      "input-name-changed",
      "Wave Link input name changed",
    ),
    "wave-link.input-volume-changed": event(
      "input-volume-changed",
      "Wave Link input volume changed",
    ),
    "wave-link.microphone-gain-changed": event(
      "microphone-gain-changed",
      "Wave Link microphone gain changed",
    ),
    "wave-link.microphone-balance-changed": event(
      "microphone-balance-changed",
      "Wave Link microphone balance changed",
    ),
    "wave-link.microphone-mute-changed": event(
      "microphone-mute-changed",
      "Wave Link microphone mute changed",
    ),
    "wave-link.microphone-output-volume-changed": event(
      "microphone-output-volume-changed",
      "Wave Link microphone output volume changed",
    ),
    "wave-link.microphone-setting-changed": event(
      "microphone-setting-changed",
      "Wave Link microphone setting changed",
    ),
    "wave-link.output-level-changed": event(
      "output-level-changed",
      "Wave Link output level changed",
    ),
    "wave-link.output-mute-changed": event(
      "output-mute-changed",
      "Wave Link output mute changed",
    ),
    "wave-link.output-switched": event(
      "output-switched",
      "Wave Link output switched",
    ),
    "wave-link.output-volume-changed": event(
      "output-volume-changed",
      "Wave Link output volume changed",
    ),
    "wave-link.selected-output-changed": event(
      "selected-output-changed",
      "Wave Link selected output changed",
    ),
  },
  operations: {},
}).events;
