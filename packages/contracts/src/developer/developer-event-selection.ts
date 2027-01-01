import { AutomationRuntimeFieldsSchema } from "../automation/automation-value";
import * as Schema from "effect/Schema";
import { defineSchemaEvent } from "../automation/automation-event-fields";
import { automationEventCatalog } from "../automation/automation-event-catalog";

import { supporterEventCatalog, isSupporterEvent } from "./supporter-events";

// Signed supporter events have a fixed SDK projection. Their editable Studio
// definitions remain local to each configured custom source.
export const developerEventDefinitions = {
  ...automationEventCatalog,
  ...supporterEventCatalog,
  "webhook:custom": defineSchemaEvent({
    source: "webhook",
    event: "custom",
    visibility: "restricted",
    delivery: "durable",
    presets: [],
    payload: Schema.Struct({
      source_id: Schema.String,
      name: Schema.String,
      shared: Schema.Struct({
        amount: Schema.optional(Schema.Number),
        currency: Schema.optional(
          Schema.String.check(Schema.isPattern(/^[A-Z]{3}$/)),
        ),
        quantity: Schema.optional(Schema.Number),
        months: Schema.optional(Schema.Number),
        anonymous: Schema.optional(Schema.Boolean),
      }),
    }),
  }),
  // An event named by a local author can carry any local fields. Only the
  // sender's explicit projection appears in the external contract.
  "core:custom": defineSchemaEvent({
    source: "core",
    event: "custom",
    visibility: "restricted",
    delivery: "durable",
    presets: [],
    payload: Schema.Struct({
      name: Schema.String,
      shared: Schema.optional(AutomationRuntimeFieldsSchema),
    }),
  }),
};

type EventResourceSelection =
  | { resource: "host" }
  | { resource: "webhook" }
  | { resource: "account" | "connection" | "custom"; identityField: string };
/** Explicit public selection. New sources require a deliberate resource policy.
 * Variable values retain their dedicated prefix scopes. */
export function selectDeveloperAutomationEvents(): Record<
  string,
  EventResourceSelection
> {
  return Object.fromEntries(
    Object.entries(developerEventDefinitions).flatMap(
      ([id, entry]): [string, EventResourceSelection][] => {
        if (
          id.startsWith("*:") ||
          id === "automation:automation.value" ||
          ("inputKind" in entry && entry.inputKind !== "event")
        )
          return [];
        if (isSupporterEvent(id))
          return [
            [id, { resource: "connection", identityField: "connection_id" }],
          ];
        if (id === "webhook:custom") return [[id, { resource: "webhook" }]];
        const fields = entry.fields;
        const source = id.slice(0, id.indexOf(":"));
        switch (source) {
          case "youtube":
            // Generic activity channel_id is a live-chat ID, not account authority.
            return "account_id" in fields
              ? [[id, { resource: "account", identityField: "account_id" }]]
              : [];
          case "joysticktv":
          case "twitch":
          case "kick": {
            const identityField =
              "account_id" in fields ? "account_id" : "channel_id";
            return identityField in fields
              ? [[id, { resource: "account", identityField }]]
              : [];
          }
          case "obs":
            return [
              [
                id,
                { resource: "connection", identityField: "obs_connection_id" },
              ],
            ];
          case "vtube":
          case "meld":
          case "voicemod":
          case "speakerbot":
          case "streamlabs-desktop":
          case "streamlabs":
          case "streamelements":
            return [
              [id, { resource: "connection", identityField: "connection_id" }],
            ];
          case "core":
            if (id === "core:custom")
              return [[id, { resource: "custom", identityField: "name" }]];
            return [
              [
                id,
                id.startsWith("core:websocket.")
                  ? { resource: "connection", identityField: "connectionId" }
                  : { resource: "host" },
              ],
            ];
          case "automation":
          case "elgato":
          case "elgato-wave-link-3":
            return [[id, { resource: "host" }]];
          default:
            return [];
        }
      },
    ),
  );
}
