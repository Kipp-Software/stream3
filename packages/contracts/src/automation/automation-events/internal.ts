import * as Schema from "effect/Schema";
import { defineIntegration } from "../automation-integration";
import { defineSchemaEvent } from "../automation-event-fields";
import {
  AutomationRuntimeFieldsSchema,
  AutomationValueSchema,
} from "../automation-value";

/** Non-provider input kinds are cataloged too; their dedicated trigger editors supply presets. */
const input = {
  version: 1,
  visibility: "restricted",
  delivery: "durable",
  payload: AutomationRuntimeFieldsSchema,
  fields: {},
  presets: [],
} as const;
export const internalAutomationEvents = defineIntegration("automation", {
  events: {
    manual: { ...input, inputKind: "manual" },
    timer: { ...input, inputKind: "timer" },
    command: { ...input, inputKind: "chat" },
    "automation.value": defineSchemaEvent({
      source: "automation",
      event: "automation.value",
      visibility: "restricted",
      delivery: "durable",
      payload: Schema.Struct({
        scope: Schema.String,
        key: Schema.String,
        userLogin: Schema.optional(Schema.String),
        previous: AutomationValueSchema,
        current: AutomationValueSchema,
        previousExists: Schema.Boolean,
        currentExists: Schema.Boolean,
      }),
      example: {
        scope: "global",
        key: "count",
        previous: 0,
        current: 1,
        previousExists: true,
        currentExists: true,
      },
      presets: [],
    }),
  },
  operations: {},
}).events;
