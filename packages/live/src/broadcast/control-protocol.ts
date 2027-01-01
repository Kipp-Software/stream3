import * as Schema from "effect/Schema";
import {
  EngineAddressSchema,
  EngineSecretSchema,
} from "../engine/transport.ts";
import {
  AccountSchema,
  YoutubeBroadcastTargetSchema,
  AccountDestinationSchema,
  MultistreamStateSchema,
  StreamKeySchema,
  StreamServerSchema,
} from "@stream3/contracts";

export const broadcastProtocol = 1;
// Empty is the unconfigured state before Live finishes engine startup.
const engineEndpoint = Schema.Union([EngineAddressSchema, Schema.Literal("")]);
export const BroadcastStopSchema = Schema.Union([
  Schema.Struct({
    intent: Schema.Literal("maintenance"),
    expectedAddress: engineEndpoint,
  }),
  Schema.Struct({
    intent: Schema.Literal("shutdown"),
    expectedAddress: engineEndpoint,
  }),
  Schema.Struct({ intent: Schema.Literal("release") }),
]);
export type BroadcastStop = typeof BroadcastStopSchema.Type;
/** Process disposal releases owned media without targeting an observed stream. */
export const releaseBroadcast = {
  intent: "release",
} as const satisfies BroadcastStop;
export const controlLimits = {
  requests: 16,
  frameBytes: 1024 * 1024,
  bufferBytes: 2 * 1024 * 1024,
  timeoutMs: 60_000,
};
export const DescriptorSchema = Schema.Struct({
  protocol: Schema.Int,
  pid: Schema.Number,
  hostId: Schema.String,
  token: Schema.String,
  port: Schema.Number,
});
export type BroadcastDescriptor = Schema.Schema.Type<typeof DescriptorSchema>;
export const ConfigureSchema = Schema.Struct({
  obs: Schema.Union([
    Schema.Struct({
      address: Schema.Literal(""),
      password: Schema.Literal(""),
    }),
    Schema.Struct({
      address: EngineAddressSchema,
      password: EngineSecretSchema,
    }),
  ]),
  accounts: Schema.Array(AccountSchema),
});
export type BroadcastConfiguration = typeof ConfigureSchema.Type;
export const ProjectionSchema = Schema.Struct({
  state: MultistreamStateSchema,
  recovery: Schema.Boolean,
  youtube: Schema.NullOr(YoutubeBroadcastTargetSchema),
});
export type BroadcastProjection = Schema.Schema.Type<typeof ProjectionSchema>;
const endpoint = Schema.Struct({
  server: StreamServerSchema,
  key: StreamKeySchema,
});
export const CredentialsSchema = Schema.Struct({
  ...endpoint.fields,
  portrait: Schema.optional(endpoint),
  youtube: Schema.optional(YoutubeBroadcastTargetSchema),
});
export const PrepareSchema = AccountDestinationSchema;
export const InvokeSchema = Schema.Struct({
  path: Schema.String,
  input: Schema.Unknown,
});
export const FrameSchema = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("request"),
    id: Schema.String,
    method: Schema.String,
    payload: Schema.Unknown,
  }),
  Schema.Struct({
    type: Schema.Literal("success"),
    id: Schema.String,
    value: Schema.Unknown,
  }),
  Schema.Struct({
    type: Schema.Literal("failure"),
    id: Schema.String,
    message: Schema.String,
    status: Schema.Number,
  }),
  Schema.Struct({ type: Schema.Literal("cancel"), id: Schema.String }),
]);
export type ControlFrame = Schema.Schema.Type<typeof FrameSchema>;
