import * as Schema from "effect/Schema";
import { defineIntegration } from "../automation-integration";
import { defineSchemaEvent } from "../automation-event-fields";
const event = (name: string, label: string) =>
  defineSchemaEvent({
    source: "elgato",
    event: `control-center.${name}`,
    visibility: "restricted",
    delivery: "durable",
    payload: Schema.Struct({
      deviceId: Schema.String,
      name: Schema.String,
      serialNumber: Schema.String,
      power: Schema.Boolean,
      brightness: Schema.Number,
      temperature: Schema.Number,
    }),
    example: {
      deviceId: "key-light",
      name: "Key Light",
      serialNumber: "example",
      power: true,
      brightness: 50,
      temperature: 250,
    },
    presets: [
      {
        placement: { root: "elgato-control-center", group: "lights" },
        key: `elgato:control-center.${name}`,
        event: `control-center.${name}`,
        source: "elgato",
        label,
      },
    ],
  });
export const controlCenterAutomationEvents = defineIntegration("elgato", {
  events: {
    "control-center.brightness-changed": event(
      "brightness-changed",
      "Control Center brightness changed",
    ),
    "control-center.device-added": event(
      "device-added",
      "Control Center device added",
    ),
    "control-center.device-removed": event(
      "device-removed",
      "Control Center device removed",
    ),
    "control-center.configuration-changed": event(
      "configuration-changed",
      "Control Center configuration changed",
    ),
    "control-center.power-changed": event(
      "power-changed",
      "Control Center power changed",
    ),
    "control-center.powered-on": event(
      "powered-on",
      "Control Center powered on",
    ),
    "control-center.powered-off": event(
      "powered-off",
      "Control Center powered off",
    ),
    "control-center.renamed": event("renamed", "Control Center device renamed"),
    "control-center.temperature-changed": event(
      "temperature-changed",
      "Control Center temperature changed",
    ),
  },
  operations: {},
}).events;
