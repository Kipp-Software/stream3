import * as Schema from "effect/Schema";
import { bindCatalog, defineCatalog } from "./automation-catalog-core";
const text = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const common = { id: text(100), enabled: Schema.Boolean, token: text(500) };
export const CoreWebsocketConfigurationSchema = Schema.Union([
  Schema.Struct({
    ...common,
    kind: Schema.Literal("client"),
    url: text(2000),
    reconnect: Schema.Boolean,
    sharedReadOnly: Schema.optional(Schema.Boolean),
  }),
  Schema.Struct({
    ...common,
    kind: Schema.Literal("server"),
    port: Schema.Int.check(
      Schema.isGreaterThanOrEqualTo(1024),
      Schema.isLessThanOrEqualTo(65535),
    ),
  }),
]);
export type CoreWebsocketConfiguration =
  typeof CoreWebsocketConfigurationSchema.Type;
export const coreWebsocketOperationSchemas = defineCatalog({
  "websocket-configure": Schema.Struct({
    type: Schema.Literal("websocket-configure"),
    configuration: CoreWebsocketConfigurationSchema,
  }),
  "websocket-send": Schema.Struct({
    type: Schema.Literal("websocket-send"),
    id: text(100),
    peerId: text(100),
    message: text(10000),
  }),
  "websocket-status": Schema.Struct({
    type: Schema.Literal("websocket-status"),
    id: text(100),
  }),
});
export type CoreWebsocketOperation =
  (typeof coreWebsocketOperationSchemas)[keyof typeof coreWebsocketOperationSchemas]["Type"];
export function newCoreWebsocketOperation(
  type: CoreWebsocketOperation["type"],
): CoreWebsocketOperation {
  switch (type) {
    case "websocket-configure":
      return {
        type,
        configuration: {
          id: "socket",
          kind: "client",
          url: "ws://127.0.0.1:8080",
          enabled: true,
          token: "",
          reconnect: true,
        },
      };
    case "websocket-send":
      return { type, id: "socket", peerId: "", message: "" };
    case "websocket-status":
      return { type, id: "socket" };
  }
}
export const coreWebsocketActionCatalog = bindCatalog(
  coreWebsocketOperationSchemas,
  {
    "websocket-configure": {
      label: "Configure WebSocket",
      output: Schema.Struct({ configured: Schema.Boolean }),
      policy: { effect: "write", retry: "never" } as const,
      create: () => newCoreWebsocketOperation("websocket-configure"),
    },
    "websocket-send": {
      label: "Send WebSocket message",
      output: Schema.Struct({ sent: Schema.Int }),
      policy: { effect: "write", retry: "never" } as const,
      create: () => newCoreWebsocketOperation("websocket-send"),
    },
    "websocket-status": {
      label: "WebSocket status",
      output: Schema.Struct({
        id: Schema.String,
        state: Schema.Literals([
          "disabled",
          "binding",
          "listening",
          "connecting",
          "connected",
          "disconnected",
          "failed",
        ]),
        intake: Schema.Literals(["ready", "blocked"]),
        reason: Schema.String,
        code: Schema.String,
        peers: Schema.Int,
        pending: Schema.Int,
      }),
      policy: { effect: "read", retry: "safe" } as const,
      create: () => newCoreWebsocketOperation("websocket-status"),
    },
  },
);
