import * as Schema from "effect/Schema";
import { YoutubeModerationIdentitySchema } from "./youtube-moderation";
import {
  YoutubeBroadcastLifecycleSchema,
  YoutubeBroadcastPrivacySchema,
  YoutubeBroadcastTimeSchema,
  YoutubeBroadcastTitleSchema,
} from "./youtube-broadcast-events";
export const youtubeBroadcastLimit = 20;
export const youtubeBroadcastNonLiveTimeoutMs = 10 * 60 * 1000;
const time = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
const revision = time;
export const YoutubeBroadcastMonitoringRowSchema = Schema.Struct({
  id: YoutubeModerationIdentitySchema,
  title: Schema.optional(YoutubeBroadcastTitleSchema),
  status: Schema.optional(YoutubeBroadcastLifecycleSchema),
  privacy: Schema.optional(YoutubeBroadcastPrivacySchema),
  publishedAt: Schema.optional(YoutubeBroadcastTimeSchema),
  monitoredAt: Schema.optional(time),
  monitoring: Schema.Boolean,
  nonLiveDeadline: Schema.optional(time),
});
export type YoutubeBroadcastMonitoringRow =
  typeof YoutubeBroadcastMonitoringRowSchema.Type;
const rows = Schema.Array(YoutubeBroadcastMonitoringRowSchema).check(
  Schema.isMaxLength(youtubeBroadcastLimit),
  Schema.makeFilter(
    (value) => new Set(value.map((row) => row.id)).size === value.length,
  ),
);
export const YoutubeBroadcastMonitoringStatusSchema = Schema.Struct({
  accountId: Schema.NullOr(YoutubeModerationIdentitySchema),
  revision,
  autoMonitorLive: Schema.Boolean,
  connected: Schema.Boolean,
  health: Schema.Literals([
    "idle",
    "loading",
    "ready",
    "degraded",
    "unavailable",
  ]),
  error: Schema.optional(Schema.String.check(Schema.isMaxLength(2000))),
  updatedAt: Schema.NullOr(time),
  inventoryUpdatedAt: Schema.NullOr(time),
  inventory: rows,
  monitored: rows,
}).check(
  Schema.makeFilter(
    (value) =>
      value.monitored.every((row) => row.monitoring) &&
      value.inventory.every(
        (row) =>
          row.monitoring ===
          value.monitored.some((other) => other.id === row.id),
      ),
  ),
);
export type YoutubeBroadcastMonitoringStatus =
  typeof YoutubeBroadcastMonitoringStatusSchema.Type;
export const YoutubeBroadcastMonitoringChangeSchema = Schema.Union([
  Schema.Struct({
    revision,
    type: Schema.Literal("monitor"),
    broadcastId: YoutubeModerationIdentitySchema,
  }),
  Schema.Struct({
    revision,
    type: Schema.Literal("unmonitor"),
    broadcastId: YoutubeModerationIdentitySchema,
  }),
  Schema.Struct({
    revision,
    type: Schema.Literal("auto"),
    enabled: Schema.Boolean,
  }),
]);
export type YoutubeBroadcastMonitoringChange =
  typeof YoutubeBroadcastMonitoringChangeSchema.Type;
