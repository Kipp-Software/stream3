import { RendererReportSchema } from "./renderer-health";
import * as Schema from "effect/Schema";

const monitorReads = ["/api/live/preview", "/api/obs/audio-levels"] as const;
export const isMonitorRead = Schema.is(Schema.Literals(monitorReads));

/** Live transport carries replaceable reads and ephemeral renderer observations. Commands retain their durable
 * HTTP acknowledgement contract and can never be replayed by this connection. */
export const LiveReadPathSchema = Schema.Literals([
  "/api/host/descriptor",
  ...monitorReads,
  "/api/state",
  "/api/sync",
  "/api/overlay/sync",
]);
export type LiveReadPath = Schema.Schema.Type<typeof LiveReadPathSchema>;
const id = Schema.Int.check(
  Schema.isBetween({ minimum: 0, maximum: 2147483647 }),
);
const token = Schema.String.check(Schema.isMaxLength(4096));
export const LiveClientFrameSchema = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("health"),
    id,
    token,
    protocol: Schema.Int,
    report: RendererReportSchema,
  }),
  Schema.Struct({
    type: Schema.Literal("read"),
    id,
    token,
    protocol: Schema.Int,
    path: LiveReadPathSchema,
    input: Schema.Unknown,
  }),
  Schema.Struct({
    type: Schema.Literal("chat"),
    id,
    token,
    protocol: Schema.Int,
    query: Schema.String.check(Schema.isMaxLength(20000)),
  }),
  Schema.Struct({ type: Schema.Literal("cancel"), id }),
]);
export type LiveClientFrame = Schema.Schema.Type<typeof LiveClientFrameSchema>;
export const LiveServerFrameSchema = Schema.Union([
  Schema.Struct({ type: Schema.Literal("result"), id, value: Schema.Unknown }),
  Schema.Struct({ type: Schema.Literal("chat"), id, value: Schema.Unknown }),
  Schema.Struct({
    type: Schema.Literal("error"),
    id,
    error: Schema.String,
    status: Schema.Int,
    code: Schema.String,
  }),
]);
export type LiveServerFrame = Schema.Schema.Type<typeof LiveServerFrameSchema>;
export const liveTransportLimits = {
  connections: 128,
  perConnection: 16,
  operations: 256,
  incomingBytes: 32768,
  responseBytes: 64 * 1024 * 1024,
  retainedBytes: 128 * 1024 * 1024,
};
