import * as Schema from "effect/Schema";
import { defineSchemaEvent } from "../automation-event-fields";
const payload = Schema.Struct({
  control_id: Schema.String,
  session_id: Schema.String,
  application_version: Schema.String,
  platform: Schema.String,
  device_count: Schema.Int,
  button_count: Schema.Int,
  devices_json: Schema.String,
});
const example = {
  control_id: "deck-control",
  session_id: "deck-session",
  application_version: "6.9",
  platform: "mac",
  device_count: 1,
  button_count: 3,
  devices_json: "[]",
};
export const streamDeckEvents = {
  "elgato:stream-deck.dial-rotated": defineSchemaEvent({
    source: "elgato",
    event: "stream-deck.dial-rotated",
    visibility: "restricted",
    delivery: "durable",
    payload: Schema.Struct({
      control_id: Schema.String,
      session_id: Schema.String,
      button_id: Schema.String,
      assignment_id: Schema.String,
      ticks: Schema.Int,
      pressed: Schema.Boolean,
    }),
    example: {
      control_id: example.control_id,
      session_id: example.session_id,
      button_id: "volume",
      assignment_id: "",
      ticks: -2,
      pressed: false,
    },
    presets: [
      {
        placement: { root: "elgato-stream-deck", group: "deck" },
        key: "elgato.stream-deck.dial-rotated",
        label: "Stream Deck / Dial rotated",
        source: "elgato",
        event: "stream-deck.dial-rotated",
      },
    ],
  }),
  "elgato:stream-deck.connected": defineSchemaEvent({
    source: "elgato",
    event: "stream-deck.connected",
    visibility: "restricted",
    delivery: "durable",
    payload,
    example,
    presets: [
      {
        placement: { root: "elgato-stream-deck", group: "deck" },
        key: "elgato.stream-deck.connected",
        label: "Stream Deck / Connected",
        source: "elgato",
        event: "stream-deck.connected",
      },
    ],
  }),
  "elgato:stream-deck.disconnected": defineSchemaEvent({
    source: "elgato",
    event: "stream-deck.disconnected",
    visibility: "restricted",
    delivery: "durable",
    payload,
    example,
    presets: [
      {
        placement: { root: "elgato-stream-deck", group: "deck" },
        key: "elgato.stream-deck.disconnected",
        label: "Stream Deck / Disconnected",
        source: "elgato",
        event: "stream-deck.disconnected",
      },
    ],
  }),
  "elgato:stream-deck.info": defineSchemaEvent({
    source: "elgato",
    event: "stream-deck.info",
    visibility: "restricted",
    delivery: "durable",
    payload,
    example,
    presets: [
      {
        placement: { root: "elgato-stream-deck", group: "deck" },
        key: "elgato.stream-deck.info",
        label: "Stream Deck / Info",
        source: "elgato",
        event: "stream-deck.info",
      },
    ],
  }),
};
