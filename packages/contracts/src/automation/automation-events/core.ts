import * as Schema from "effect/Schema";
import { defineSchemaEvent } from "../automation-event-fields";
const event = <
  const S extends Schema.Top & { readonly DecodingServices: never },
>(
  name: string,
  label: string,
  payload: S,
  example: S["Type"],
) =>
  defineSchemaEvent({
    source: "core",
    event: name,
    visibility: "restricted",
    delivery: "durable",
    payload,
    example,
    presets: [
      {
        placement: { root: "automations", group: "signals" },
        key: `core:${name}`,
        event: name,
        source: "core",
        platform: "custom",
        label,
      },
    ],
  });
const quote = Schema.Struct({
  quote_id: Schema.Number,
  quote_text: Schema.String,
  quote_author: Schema.String,
  quote_game: Schema.String,
  quote_time: Schema.Number,
});
const quoteExample = {
  quote_id: 1,
  quote_text: "A memorable moment",
  quote_author: "Alex",
  quote_game: "Creative",
  quote_time: 1700000000000,
};
export const coreAutomationEvents = {
  "core:started": event(
    "started",
    "Live host started",
    Schema.Struct({ startedAt: Schema.String }),
    { startedAt: "2026-10-26T12:00:00.000Z" },
  ),
  "core:custom": event(
    "custom",
    "Custom local event",
    Schema.Struct({ name: Schema.String }),
    { name: "example" },
  ),
  "core:quote.added": event("quote.added", "Quote added", quote, quoteExample),
  "core:quote.show": event("quote.show", "Show quote", quote, quoteExample),
};
