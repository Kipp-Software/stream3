import * as Schema from "effect/Schema";
import { defineIntegration } from "../automation-integration";
import { defineSchemaEvent } from "../automation-event-fields";
const groupEvent = (event: string, label: string) =>
  defineSchemaEvent({
    source: "automation",
    event,
    visibility: "restricted",
    delivery: "durable",
    payload: Schema.Struct({
      group_id: Schema.String,
      group_name: Schema.String,
      affected: Schema.Number,
      user_id: Schema.String,
      platform: Schema.String,
    }),
    example: {
      group_id: "example-group",
      group_name: "Regulars",
      affected: 1,
      user_id: "123",
      platform: "twitch",
    },
    presets: [
      {
        placement: { root: "automations", group: "run" },
        key: `automation:${event}`,
        event,
        source: "automation",
        label,
      },
    ],
  });
export const coreGroupAutomationEvents = defineIntegration("automation", {
  events: {
    "group.added": groupEvent("group.added", "User group added"),
    "group.removed": groupEvent("group.removed", "User group removed"),
    "group.cleared": groupEvent("group.cleared", "User group cleared"),
    "group.users-added": groupEvent(
      "group.users-added",
      "Users added to group",
    ),
    "group.users-removed": groupEvent(
      "group.users-removed",
      "Users removed from group",
    ),
  },
  operations: {},
}).events;
