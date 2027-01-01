import { defineCatalog, catalogSchema } from "./automation-catalog-core";
import { automationObsFilterSchemas } from "./automation-obs-filters";
import { automationObsVisibilitySchemas } from "./automation-obs-visibility";
import { automationObsScreenshotSchema } from "./automation-obs-screenshot";
import { automationObsColorSchema } from "./automation-obs-color";
import * as Schema from "effect/Schema";
const text = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const number = (min: number, max: number) =>
  Schema.Number.check(
    Schema.isFinite(),
    Schema.isBetween({ minimum: min, maximum: max }),
  );
export function automationObsExtraSchemas(draft: boolean) {
  const inputName = draft
    ? text(200)
    : text(200).check(Schema.isMinLength(1, { message: "Choose an input." }));
  return defineCatalog({
    "stream-state": Schema.Struct({
      type: Schema.Literal("stream-state"),
      streaming: Schema.Boolean,
    }),
    screenshot: automationObsScreenshotSchema(draft),
    ...automationObsFilterSchemas(draft),
    ...automationObsVisibilitySchemas(draft),
    "audio-track": Schema.Struct({
      type: Schema.Literal("audio-track"),
      name: inputName,
      track: number(1, 6).check(Schema.isInt()),
      state: Schema.Literals(["active", "inactive", "toggle"]),
    }),
    "audio-balance": Schema.Struct({
      type: Schema.Literal("audio-balance"),
      name: inputName,
      balance: number(0, 1),
    }),
    "audio-sync": Schema.Struct({
      type: Schema.Literal("audio-sync"),
      name: inputName,
      milliseconds: number(-950, 20000).check(Schema.isInt()),
    }),
    "studio-mode": Schema.Struct({
      type: Schema.Literal("studio-mode"),
      enabled: Schema.Boolean,
    }),
    "browser-refresh": Schema.Struct({
      type: Schema.Literal("browser-refresh"),
      name: inputName,
    }),
    "input-text": Schema.Struct({
      type: Schema.Literal("input-text"),
      name: inputName,
      scene: Schema.optional(inputName),
      text: text(2000),
    }),
    "input-url": Schema.Struct({
      type: Schema.Literal("input-url"),
      name: inputName,
      scene: Schema.optional(inputName),
      url: text(2000),
    }),
    "input-file": Schema.Struct({
      type: Schema.Literal("input-file"),
      name: inputName,
      scene: Schema.optional(inputName),
      path: text(2000),
    }),
    "color-source": Schema.Struct({
      type: Schema.Literal("color-source"),
      scene: inputName,
      name: inputName,
      color: automationObsColorSchema(draft),
    }),
    flip: Schema.Struct({
      type: Schema.Literal("flip"),
      scene: inputName,
      name: inputName,
      axis: Schema.Literals(["horizontal", "vertical", "both"]),
    }),
    rotate: Schema.Struct({
      type: Schema.Literal("rotate"),
      scene: inputName,
      name: inputName,
      degrees: number(-360, 360),
      mode: Schema.Literals(["absolute", "relative"]),
    }),
    transform: Schema.Struct({
      type: Schema.Literal("transform"),
      scene: text(200),
      name: inputName,
      x: number(-100000, 100000),
      y: number(-100000, 100000),
      scaleX: number(-100, 100),
      scaleY: number(-100, 100),
      rotation: number(-360, 360),
    }),
    replay: Schema.Struct({
      type: Schema.Literal("replay"),
      action: Schema.Literals(["start", "stop", "save"]),
    }),
  });
}
export const AutomationObsExtraSchema = automationObsExtraSchema(false);
export const SpeechVoiceSchema = Schema.Struct({
  name: text(200).check(Schema.isMinLength(1)),
  language: text(80),
  local: Schema.Boolean,
  preferred: Schema.Boolean,
});
export const AudioPlaybackSchemas = defineCatalog({
  sound: Schema.Struct({
    type: Schema.Literal("sound"),
    assetId: text(100),
    deviceId: text(200),
    volume: number(0, 1),
  }),
  speech: Schema.Struct({
    type: Schema.Literal("speech"),
    text: text(2000),
    voice: text(200),
    rate: number(0.1, 3),
    pitch: number(0, 2),
    volume: number(0, 1),
  }),
});
export const AudioPlaybackSchema = catalogSchema(AudioPlaybackSchemas);
const soundOptions = {
  deviceId: text(200),
  volume: number(0, 1),
  name: text(200),
  useFilename: Schema.Boolean,
  wait: Schema.Boolean,
};
export const AutomationAudioSchemas = defineCatalog({
  ...AudioPlaybackSchemas,
  voices: Schema.Struct({
    type: Schema.Literal("voices"),
    offset: Schema.optional(
      Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 255 })),
    ),
  }),
  "speech-stop": Schema.Struct({
    type: Schema.Literal("speech-stop"),
    name: text(200),
  }),
  speech: Schema.Struct({
    ...AudioPlaybackSchemas.speech.fields,
    name: Schema.optional(text(200)),
    wait: Schema.optional(Schema.Boolean),
  }),
  sound: Schema.Struct({
    ...AudioPlaybackSchemas.sound.fields,
    name: Schema.optional(text(200)),
    wait: Schema.optional(Schema.Boolean),
  }),
  "sound-file": Schema.Struct({
    type: Schema.Literal("sound-file"),
    path: text(2000),
    ...soundOptions,
  }),
  "sound-folder": Schema.Struct({
    type: Schema.Literal("sound-folder"),
    path: text(2000),
    recursive: Schema.Boolean,
    ...soundOptions,
  }),
  stop: Schema.Struct({ type: Schema.Literal("stop"), name: text(200) }),
  "stop-all": Schema.Struct({ type: Schema.Literal("stop-all") }),
});
export const AutomationAudioSchema = catalogSchema(AutomationAudioSchemas);
export const AudioAssetSchema = Schema.Struct({
  id: text(100),
  name: text(200),
  mime: text(100),
  bytes: Schema.Number,
});
export const AudioJobSchema = Schema.Struct({
  id: text(100),
  operation: AudioPlaybackSchema,
  data: Schema.optional(text(15000000)),
  mime: Schema.optional(text(100)),
});
/** Bounded process-lifetime playback evidence, distinct from the originating run. */
export const AudioOutcomeSchema = Schema.Struct({
  id: text(200),
  operation: Schema.Literals(["sound", "speech"]),
  background: Schema.Boolean,
  finishedAt: Schema.Number,
  outcome: Schema.Literals([
    "completed",
    "stopped",
    "failed",
    "uncertain",
    "interrupted",
    "defect",
  ]),
  error: Schema.NullOr(text(500)),
});
export type AudioOutcome = typeof AudioOutcomeSchema.Type;
export type AutomationAudio = Schema.Schema.Type<typeof AutomationAudioSchema>;
export type AudioJob = Schema.Schema.Type<typeof AudioJobSchema>;

/** Scan persisted draft/plan snapshots without depending on their container shape. */
export function referencesSound(value: unknown, id: string): boolean {
  if (Array.isArray(value))
    return value.some((item) => referencesSound(item, id));
  if (!value || typeof value !== "object") return false;
  if (
    "type" in value &&
    value.type === "sound" &&
    "assetId" in value &&
    value.assetId === id
  )
    return true;
  return Object.values(value).some((item) => referencesSound(item, id));
}

export function automationObsExtraSchema(draft: boolean) {
  return catalogSchema(automationObsExtraSchemas(draft));
}
