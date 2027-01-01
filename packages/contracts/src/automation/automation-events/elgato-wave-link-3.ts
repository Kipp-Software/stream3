import * as Schema from "effect/Schema";
import { defineSchemaEvent } from "../automation-event-fields";
import { AutomationValueSchema } from "../automation-value";
export const waveLink3EventNames = [
  "connected",
  "disconnected",
  "channels.changed",
  "channel.changed",
  "channel.updated",
  "channel.effects.changed",
  "channel.mute.changed",
  "channel.volume.changed",
  "input.devices.changed",
  "input.updated",
  "input.gain.changed",
  "input.dsp-effects.changed",
  "mixes.changed",
  "mix.changed",
  "mix.updated",
  "output.main.changed",
  "output.updated",
  "output.mix.changed",
  "profile.requested",
  "app.focused",
  "meter.updated",
  "error",
] as const;
export type WaveLink3EventName = (typeof waveLink3EventNames)[number];
/** Payloads contain only bounded routing/control data; audio and image bytes are excluded. */
export const waveLink3AutomationEvents = Object.fromEntries(
  waveLink3EventNames.map((name) => [
    `elgato-wave-link-3:${name}`,
    defineSchemaEvent({
      source: "elgato-wave-link-3",
      event: name,
      visibility: "restricted",
      delivery: name === "meter.updated" ? "ephemeral" : "durable",
      payload: Schema.Struct({
        id: Schema.String,
        data: AutomationValueSchema,
      }),
      example: { id: "example", data: { name: "Example" } },
      presets: [
        {
          placement: { root: "elgato-wave-link-3", group: "wave3" },
          key: `elgato-wave-link-3:${name}`,
          event: name,
          source: "elgato-wave-link-3",
          platform: "custom",
          label: `Wave Link 3 / ${name.replaceAll(".", " ")}`,
        },
      ],
    }),
  ]),
);
