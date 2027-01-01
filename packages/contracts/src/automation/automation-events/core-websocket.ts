import * as Schema from "effect/Schema";
import { defineSchemaEvent } from "../automation-event-fields";
const base = {
  connectionId: Schema.String,
  kind: Schema.Literals(["client", "server"]),
  peerId: Schema.String,
};
const connection = (kind: "client" | "server", event: "opened" | "closed") =>
  defineSchemaEvent({
    source: "core",
    event: `websocket.${kind}.${event}`,
    visibility: "public",
    delivery: "durable",
    payload:
      event === "closed"
        ? Schema.Struct({ ...base, code: Schema.Int, reason: Schema.String })
        : Schema.Struct(base),
    example: {
      connectionId: "socket",
      kind,
      peerId: "client",
      ...(event === "closed" ? { code: 1000, reason: "" } : {}),
    },
    presets: [
      {
        placement: { root: "system", group: "websocket" },
        key: `core.websocket.${kind}.${event}`,
        source: "core",
        event: `websocket.${kind}.${event}`,
        label: `Core / WebSocket ${kind} ${event}`,
      },
    ],
  });
const message = (kind: "client" | "server") =>
  defineSchemaEvent({
    source: "core",
    event: `websocket.${kind}.message`,
    visibility: "public",
    delivery: "durable",
    payload: Schema.Struct({
      ...base,
      message: Schema.String,
      data: Schema.String,
      binary: Schema.Boolean,
    }),
    example: {
      connectionId: "socket",
      kind,
      peerId: "client",
      message: "hello",
      data: "hello",
      binary: false,
    },
    presets: [
      {
        placement: { root: "system", group: "websocket" },
        key: `core.websocket.${kind}.message`,
        source: "core",
        event: `websocket.${kind}.message`,
        label: `Core / WebSocket ${kind} message`,
      },
    ],
  });
export const coreWebsocketEvents = {
  "core:websocket.client.opened": connection("client", "opened"),
  "core:websocket.client.closed": connection("client", "closed"),
  "core:websocket.client.message": message("client"),
  "core:websocket.server.opened": connection("server", "opened"),
  "core:websocket.server.closed": connection("server", "closed"),
  "core:websocket.server.message": message("server"),
  "core:websocket.error": defineSchemaEvent({
    source: "core",
    event: "websocket.error",
    visibility: "public",
    delivery: "durable",
    payload: Schema.Struct({
      connectionId: Schema.String,
      kind: Schema.String,
      error: Schema.String,
    }),
    example: {
      connectionId: "socket",
      kind: "client",
      error: "Connection stopped",
    },
    presets: [
      {
        placement: { root: "system", group: "websocket" },
        key: "core.websocket.error",
        source: "core",
        event: "websocket.error",
        label: "Core / WebSocket error",
      },
    ],
  }),
};
