import * as Schema from "effect/Schema";
import {
  ObsInputSettingsSchema,
  ObsSourceFieldSchema,
} from "./obs-source-creation";
const text = Schema.String.check(Schema.isMaxLength(4096));
const name = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(200),
);
const track = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 6 }));
// The media source plays one local file. Keep its action vocabulary shared
// by automation validation, editor choices and the engine protocol.
export const obsMediaActions = ["play", "pause", "stop", "restart"] as const;
export const AudioMonitorSchema = Schema.Literals([
  "OBS_MONITORING_TYPE_NONE",
  "OBS_MONITORING_TYPE_MONITOR_ONLY",
  "OBS_MONITORING_TYPE_MONITOR_AND_OUTPUT",
]);
export const AudioValuesSchema = Schema.Struct({
  muted: Schema.Boolean,
  volumeDb: Schema.Number.check(
    Schema.isBetween({ minimum: -100, maximum: 26 }),
  ),
  balance: Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 1 })),
  syncOffset: Schema.Int.check(
    Schema.isBetween({ minimum: -950, maximum: 20000 }),
  ),
  monitor: AudioMonitorSchema,
  tracks: Schema.Array(track).check(Schema.isMaxLength(6)),
});
export const AudioPatchSchema = Schema.Struct({
  muted: Schema.optional(AudioValuesSchema.fields.muted),
  volumeDb: Schema.optional(AudioValuesSchema.fields.volumeDb),
  balance: Schema.optional(AudioValuesSchema.fields.balance),
  syncOffset: Schema.optional(AudioValuesSchema.fields.syncOffset),
  monitor: Schema.optional(AudioValuesSchema.fields.monitor),
  tracks: Schema.optional(AudioValuesSchema.fields.tracks),
});
export const productionLimits = {
  sources: 256,
  scenes: 128,
  containers: 256,
} as const;
export const sourceRectLimit = 32768;
const coordinate = Schema.Int.check(
  Schema.isBetween({ minimum: -sourceRectLimit, maximum: sourceRectLimit }),
);
const dimension = Schema.Int.check(
  Schema.isBetween({ minimum: 1, maximum: sourceRectLimit }),
);
const size = Schema.Struct({ width: dimension, height: dimension });
export const SourceRectSchema = Schema.Struct({
  x: coordinate,
  y: coordinate,
  ...size.fields,
});
export type SourceRect = typeof SourceRectSchema.Type;
export const SourceGeometrySchema = Schema.Struct({
  canvas: size,
  source: size,
  rect: SourceRectSchema,
  revision: Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/)),
  current: Schema.Boolean,
  enabled: Schema.Boolean,
});
export type SourceGeometry = typeof SourceGeometrySchema.Type;

const validRect = Schema.is(SourceRectSchema);
export function validSourceRect(
  rect: SourceRect,
  canvas: SourceGeometry["canvas"],
) {
  return (
    validRect(rect) &&
    rect.x < canvas.width &&
    rect.y < canvas.height &&
    rect.x + rect.width > 0 &&
    rect.y + rect.height > 0
  );
}

export const SourceLibrarySchema = Schema.Struct({
  sources: Schema.Array(
    Schema.Struct({
      inputUuid: text,
      inputName: text,
      inputKind: text,
      configurable: Schema.Boolean,
      placements: Schema.Array(
        Schema.Struct({
          sceneUuid: text,
          sceneName: text,
          sceneItemId: Schema.Int,
          group: Schema.Boolean,
          enabled: Schema.Boolean,
        }),
      ),
      audio: Schema.NullOr(AudioValuesSchema),
    }),
  ),
});
export const SourceFiltersSchema = Schema.Struct({
  available: Schema.Array(Schema.Struct({ kind: text, label: text })),
  filters: Schema.Array(
    Schema.Struct({
      name: text,
      kind: text,
      enabled: Schema.Boolean,
      index: Schema.Int,
      settings: ObsInputSettingsSchema,
      fields: Schema.Array(ObsSourceFieldSchema),
      configurable: Schema.Boolean,
    }),
  ),
});
export const FilterCommandSchema = Schema.Union([
  Schema.Struct({
    action: Schema.Literal("create"),
    inputUuid: text,
    kind: text,
    name,
  }),
  Schema.Struct({
    action: Schema.Literal("update"),
    inputUuid: text,
    name,
    settings: ObsInputSettingsSchema,
  }),
  Schema.Struct({
    action: Schema.Literal("enabled"),
    inputUuid: text,
    name,
    enabled: Schema.Boolean,
  }),
  Schema.Struct({
    action: Schema.Literal("move"),
    inputUuid: text,
    name,
    index: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 63 })),
  }),
  Schema.Struct({ action: Schema.Literal("remove"), inputUuid: text, name }),
]);
// The bundled engine uses a single profile and simple output routing.
export const liveAudioTrack = 1;
export const vodAudioTrack = 2;
export const AudioOutputSchema = Schema.Struct({
  profile: text,
  vodEnabled: Schema.Boolean,
  recordingTracks: Schema.Array(track),
  recording: Schema.Boolean,
  streaming: Schema.Boolean,
});
export const SegmentSchema = Schema.Struct({
  id: name,
  name,
  sceneUuid: text,
  audio: Schema.Array(
    Schema.Struct({
      inputUuid: text,
      muted: Schema.Boolean,
      volumeDb: AudioValuesSchema.fields.volumeDb,
    }),
  ).check(Schema.isMaxLength(32)),
});
const changeFields = {
  target: text,
  status: Schema.Literals(["pending", "applied", "restored", "preserved"]),
};
const segmentChange = Schema.Union([
  Schema.Struct({
    ...changeFields,
    kind: Schema.Literal("scene"),
    before: text,
    after: text,
  }),
  Schema.Struct({
    ...changeFields,
    kind: Schema.Literal("muted"),
    before: Schema.Boolean,
    after: Schema.Boolean,
  }),
  Schema.Struct({
    ...changeFields,
    kind: Schema.Literal("volumeDb"),
    before: AudioValuesSchema.fields.volumeDb,
    after: AudioValuesSchema.fields.volumeDb,
  }),
]);
export const SegmentReceiptSchema = Schema.Struct({
  id: text,
  name: text,
  collection: text,
  startedAt: Schema.Number,
  status: Schema.Literals(["applying", "active", "returning", "interrupted"]),
  changes: Schema.Array(segmentChange).check(Schema.isMaxLength(65)),
});
export const SegmentStateSchema = Schema.Struct({
  revision: Schema.Int,
  collection: text,
  segments: Schema.Array(SegmentSchema).check(Schema.isMaxLength(12)),
  active: Schema.NullOr(SegmentReceiptSchema),
});
export const SegmentSaveSchema = Schema.Struct({
  baseRevision: Schema.Int,
  collection: text,
  segments: SegmentStateSchema.fields.segments,
});
export const SegmentRunSchema = Schema.Struct({
  id: text,
  baseRevision: Schema.Int,
  collection: text,
});
export type AudioValues = typeof AudioValuesSchema.Type;
export type AudioPatch = typeof AudioPatchSchema.Type;
export type SourceLibrary = typeof SourceLibrarySchema.Type;
export type SourceFilters = typeof SourceFiltersSchema.Type;
export type FilterCommand = typeof FilterCommandSchema.Type;
export type AudioOutput = typeof AudioOutputSchema.Type;
export type ShowSegment = typeof SegmentSchema.Type;
export type SegmentState = typeof SegmentStateSchema.Type;
export type SegmentReceipt = typeof SegmentReceiptSchema.Type;
