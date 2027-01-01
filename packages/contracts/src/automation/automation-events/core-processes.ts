import * as Schema from "effect/Schema";
import { defineIntegration } from "../automation-integration";
import { defineSchemaEvent } from "../automation-event-fields";
const event = (name: string, label: string) =>
  defineSchemaEvent({
    source: "automation",
    event: name,
    visibility: "restricted",
    delivery: "durable",
    payload: Schema.Struct({
      watch_id: Schema.String,
      process_id: Schema.Number,
      process_name: Schema.String,
      started_at: Schema.String,
      executable: Schema.String,
      parent_process_id: Schema.Number,
      full_path: Schema.NullOr(Schema.String),
      path: Schema.NullOr(Schema.String),
      error: Schema.String,
    }),
    example: {
      watch_id: "game",
      process_id: 123,
      process_name: "game",
      started_at: "2026-10-26",
      executable: "game",
      parent_process_id: 1,
      full_path: null,
      path: null,
      error: "",
    },
    presets: [
      {
        placement: { root: "automations", group: "run" },
        key: `automation:${name}`,
        event: name,
        source: "automation",
        label,
      },
    ],
  });
export const coreProcessAutomationEvents = defineIntegration("automation", {
  events: {
    "process.started": event("process.started", "Process started"),
    "process.stopped": event("process.stopped", "Process stopped"),
    "process.error": event("process.error", "Process watcher error"),
  },
  operations: {},
}).events;
