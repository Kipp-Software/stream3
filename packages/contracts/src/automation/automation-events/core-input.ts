import * as Schema from "effect/Schema";
import { defineSchemaEvent } from "../automation-event-fields";
const modifiers = {
  ctrl: Schema.Boolean,
  alt: Schema.Boolean,
  shift: Schema.Boolean,
  meta: Schema.Boolean,
};
const exampleModifiers = { ctrl: false, alt: false, shift: false, meta: false };
const event = <S extends Schema.Top & { readonly DecodingServices: never }>(
  name: string,
  label: string,
  payload: S,
  example: S["Type"],
) =>
  defineSchemaEvent({
    source: "core",
    event: name,
    payload,
    example,
    visibility: "restricted",
    delivery: "durable",
    presets: [
      {
        placement: { root: "system", group: "desktop" },
        key: `core:${name}`,
        source: "core",
        event: name,
        platform: "custom",
        label,
      },
    ],
  });
export const coreInputEvents = {
  "core:key-press": event(
    "key-press",
    "Global key press",
    Schema.Struct({
      key: Schema.String,
      keycode: Schema.Number,
      state: Schema.Literals(["down", "up"]),
      ...modifiers,
    }),
    { key: "A", keycode: 30, state: "down", ...exampleModifiers },
  ),
  "core:mouse-click": event(
    "mouse-click",
    "Global mouse click",
    Schema.Struct({
      button: Schema.Number,
      x: Schema.Number,
      y: Schema.Number,
      clicks: Schema.Number,
      ...modifiers,
    }),
    { button: 1, x: 100, y: 100, clicks: 1, ...exampleModifiers },
  ),
  "core:input-error": event(
    "input-error",
    "Native input error",
    Schema.Struct({ message: Schema.String }),
    { message: "Native input unavailable" },
  ),
};
