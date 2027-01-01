import * as Schema from "effect/Schema";

const reference = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(200),
);
const uuid = Schema.String.check(Schema.isUUID());
const phase = Schema.Literals([
  "loading",
  "ready",
  "started",
  "presented",
  "ended",
  "error",
]);
const failure = Schema.Literals([
  "blocked",
  "unavailable",
  "interrupted",
  "timeout",
]);
export const PlayerReceiptSchema = Schema.Union([
  Schema.Struct({
    playbackId: uuid,
    status: Schema.Literals(["ready", "started", "ended"]),
  }),
  Schema.Struct({
    playbackId: uuid,
    status: Schema.Literal("presented"),
    capture: uuid,
  }),
  Schema.Struct({
    playbackId: uuid,
    status: Schema.Literal("error"),
    reason: failure,
  }),
]);
export type PlayerReceipt = typeof PlayerReceiptSchema.Type;
export const PlayerReportSchema = Schema.Struct({
  overlayId: reference,
  layerId: reference,
  version: Schema.Int,
  revision: Schema.Int,
  instance: uuid,
  receipt: Schema.optional(PlayerReceiptSchema),
});
export type PlayerReport = typeof PlayerReportSchema.Type;
export const PlayerDirectiveSchema = Schema.Struct({
  playbackId: uuid,
  queueId: reference,
  index: Schema.Int,
  itemId: reference,
  title: reference,
  status: phase,
  capture: Schema.optional(
    Schema.Struct({
      id: uuid,
      digest: Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/)),
    }),
  ),
  reason: Schema.optional(failure),
});
export type PlayerDirective = typeof PlayerDirectiveSchema.Type;
export const PlayerResponseSchema = Schema.Struct({
  identify: Schema.optional(Schema.String),
  playback: Schema.optional(PlayerDirectiveSchema),
});
export type PlayerResponse = typeof PlayerResponseSchema.Type;
export const PlayerControlSchema = Schema.Struct({
  pluginId: reference,
  pluginRevision: Schema.Int,
  command: Schema.Union([
    Schema.Struct({ type: Schema.Literals(["list", "identify"]) }),
    Schema.Struct({
      type: Schema.Literal("authorize"),
      code: Schema.String.check(Schema.isPattern(/^\d{6}$/)),
    }),
    Schema.Struct({ type: Schema.Literal("release"), session: uuid }),
    Schema.Struct({
      type: Schema.Literal("skip"),
      session: uuid,
      playbackId: uuid,
    }),
  ]),
});
export type PlayerControl = typeof PlayerControlSchema.Type;
export const PlayerRosterSchema = Schema.Struct({
  identifying: Schema.Boolean,
  players: Schema.Array(
    Schema.Struct({
      session: uuid,
      name: Schema.String,
      overlay: Schema.String,
      designated: Schema.Boolean,
      playback: Schema.optional(PlayerDirectiveSchema),
    }),
  ),
});
export type PlayerRoster = typeof PlayerRosterSchema.Type;
export const PlayerQueueSchema = Schema.Struct({
  playbackId: reference,
  policy: Schema.optional(
    Schema.Literals(["fifo", "replace", "priority", "interrupt", "coalesce"]),
  ),
  items: Schema.Array(
    Schema.Struct({
      id: reference,
      title: reference,
      priority: Schema.optional(
        Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 255 })),
      ),
      group: Schema.optional(reference),
    }),
  ).check(Schema.isMaxLength(64)),
}).check(
  Schema.makeFilter(
    (queue) =>
      !queue.policy ||
      new Set(queue.items.map((item) => item.id)).size === queue.items.length ||
      "Live queue entries need unique IDs",
  ),
);
