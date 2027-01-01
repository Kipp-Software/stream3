import { HueSwitchSchema } from "../../community/hue";
import { defineSchemaEvent } from "../automation-event-fields";

// A plugin may only subscribe to its own approved bridge. No unscoped Studio preset.
export const hueEvents = {
  "hue:switch": defineSchemaEvent({
    source: "hue",
    event: "switch",
    visibility: "restricted",
    delivery: "durable",
    payload: HueSwitchSchema,
    example: {
      switchId: "00000000-0000-4000-8000-000000000003",
      action: "initial_press",
    },
    presets: [],
  }),
};
