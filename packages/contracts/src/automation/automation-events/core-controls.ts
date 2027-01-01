import * as Schema from "effect/Schema";
import { defineSchemaEvent } from "../automation-event-fields";
export const coreControlEvents = {
  "core:command.cooldown": defineSchemaEvent({
    source: "core",
    event: "command.cooldown",
    visibility: "public",
    delivery: "durable",
    payload: Schema.Struct({
      actionId: Schema.String,
      command: Schema.String,
      commandId: Schema.String,
      commandSource: Schema.String,
      commandType: Schema.String,
      cooldownLeft: Schema.Number,
      globalCooldownLeft: Schema.Number,
      userCooldownLeft: Schema.Number,
    }),
    example: {
      actionId: "hello",
      command: "!hello",
      commandId: "hello",
      commandSource: "twitch",
      commandType: "message",
      cooldownLeft: 30,
      globalCooldownLeft: 15,
      userCooldownLeft: 30,
    },
    presets: [
      {
        placement: { root: "automations", group: "signals" },
        key: "core.command.cooldown",
        label: "Core / Command cooldown",
        source: "core",
        event: "command.cooldown",
      },
    ],
  }),
};
