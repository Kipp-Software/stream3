import { SupportersSchema, TimerSchema, CounterSchema } from "./widgets";
export * from "./widgets";
import type { TwitchBotWhisperEvents } from "../twitch/twitch-bot-whisper-events";
import type { TwitchEmoteObservations } from "../twitch/twitch-emote-events";
import { ObsCreatedPlacementSchema } from "../obs/obs-source-creation";
import type * as ProtocolTypes from "../infrastructure/protocol";
import * as Schema from "effect/Schema";
import { PluginManifestSchema, parsePluginManifest } from "../plugins/plugins";
import { BindingSchema } from "../integrations/metrics";
import { parseExpression } from "../automation/variables";
export * from "../integrations/metrics";
export * from "../automation/variables";
export * from "../integrations/custom-metrics";
export * from "../media/alerts";
import { AlertSchema, validateAlertSettings } from "../media/alerts";
import {
  ChatSettingsSchema,
  validateChatSettings,
  defaultChatSettings,
} from "../integrations/chat";
export * from "../integrations/chat";
export * from "../integrations/chat-stream";
export * from "./groups";

export const KeyframeSchema = Schema.Struct({
  offset: Schema.Number,
  x: Schema.Number,
  y: Schema.Number,
  scale: Schema.Number,
  rotate: Schema.Number,
  opacity: Schema.Number,
});
export const MotionSchema = Schema.Struct({
  duration: Schema.Number,
  delay: Schema.Number,
  iterations: Schema.Number,
  easing: Schema.Literals([
    "linear",
    "ease",
    "ease-in",
    "ease-out",
    "ease-in-out",
  ]),
  direction: Schema.Literals(["normal", "reverse", "alternate"]),
  keyframes: Schema.Array(KeyframeSchema),
});
export type LayerMotion = Schema.Schema.Type<typeof MotionSchema>;
const commonLayerFields = {
  id: Schema.String,
  name: Schema.String,
  x: Schema.Number,
  y: Schema.Number,
  width: Schema.Number,
  height: Schema.Number,
  text: Schema.String,
  color: Schema.String,
  fill: Schema.String,
  fontSize: Schema.Number,
  radius: Schema.Number,
  opacity: Schema.Number,
  visible: Schema.Boolean,
  animation: Schema.Literals([
    "none",
    "pulse",
    "slide",
    "fade",
    "spin",
    "custom",
  ]),
  motion: Schema.optional(MotionSchema),
  locked: Schema.optional(Schema.Boolean),
  groupId: Schema.optional(Schema.String),
  source: Schema.optional(Schema.String),
  fontAsset: Schema.optional(Schema.String),
  fit: Schema.optional(Schema.Literals(["contain", "cover", "fill"])),
};
const ObsSourceFramingSchema = Schema.Struct({
  zoom: Schema.Number.check(Schema.isBetween({ minimum: 1, maximum: 4 })),
  horizontal: Schema.Number.check(
    Schema.isBetween({ minimum: 0, maximum: 100 }),
  ),
  vertical: Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 100 })),
});
export const ObsSourceSettingsSchema = Schema.Struct({
  createdPlacement: Schema.optional(ObsCreatedPlacementSchema),
  inputUuid: Schema.String,
  inputName: Schema.String,
  framing: Schema.optional(ObsSourceFramingSchema),
  crop: Schema.Struct({
    left: Schema.Number,
    top: Schema.Number,
    right: Schema.Number,
    bottom: Schema.Number,
  }),
});
const noContent = {
  supporters: Schema.optional(Schema.Never),
  counter: Schema.optional(Schema.Never),
  timer: Schema.optional(Schema.Never),
  obsSource: Schema.optional(Schema.Never),
  binding: Schema.optional(Schema.Never),
  alert: Schema.optional(Schema.Never),
  captionShadow: Schema.optional(Schema.Never),
  chat: Schema.optional(Schema.Never),
  plugin: Schema.optional(Schema.Never),
};
/** The discriminant owns payload compatibility at every decoding boundary. */
export const LayerSchema = Schema.Union([
  Schema.Struct({
    ...commonLayerFields,
    ...noContent,
    kind: Schema.Literal("supporters"),
    supporters: SupportersSchema,
  }),
  Schema.Struct({
    ...commonLayerFields,
    ...noContent,
    kind: Schema.Literal("counter"),
    counter: CounterSchema,
  }),
  Schema.Struct({
    ...commonLayerFields,
    ...noContent,
    kind: Schema.Literal("timer"),
    timer: TimerSchema,
  }),
  Schema.Struct({
    ...commonLayerFields,
    ...noContent,
    kind: Schema.Literal("obs-source"),
    obsSource: ObsSourceSettingsSchema,
    animation: Schema.Literal("none"),
    motion: Schema.optional(Schema.Never),
    opacity: Schema.Literal(1),
    radius: Schema.Literal(0),
  }),
  Schema.Struct({
    ...commonLayerFields,
    ...noContent,
    kind: Schema.Literal("rect"),
  }),
  Schema.Struct({
    ...commonLayerFields,
    ...noContent,
    kind: Schema.Literal("ellipse"),
  }),
  Schema.Struct({
    ...commonLayerFields,
    ...noContent,
    kind: Schema.Literal("frame"),
  }),
  Schema.Struct({
    ...commonLayerFields,
    ...noContent,
    kind: Schema.Literal("image"),
  }),
  Schema.Struct({
    ...commonLayerFields,
    ...noContent,
    kind: Schema.Literal("text"),
    binding: Schema.optional(BindingSchema),
  }),
  Schema.Struct({
    ...commonLayerFields,
    ...noContent,
    kind: Schema.Literal("progress"),
    binding: Schema.optional(BindingSchema),
  }),
  Schema.Struct({
    ...commonLayerFields,
    ...noContent,
    kind: Schema.Literal("alert"),
    alert: Schema.optional(AlertSchema),
    captionShadow: Schema.optional(Schema.Boolean),
  }),
  Schema.Struct({
    ...commonLayerFields,
    ...noContent,
    kind: Schema.Literal("chat"),
    chat: Schema.optional(ChatSettingsSchema),
  }),
  Schema.Struct({
    ...commonLayerFields,
    ...noContent,
    kind: Schema.Literal("plugin"),
    plugin: Schema.Struct({
      manifest: PluginManifestSchema,
      componentId: Schema.String,
    }),
  }),
]);
export const GroupSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  visible: Schema.Boolean,
  locked: Schema.Boolean,
});
export type OverlayGroup = Schema.Schema.Type<typeof GroupSchema>;
export const OverlaySchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  width: Schema.Number,
  height: Schema.Number,
  background: Schema.String,
  layers: Schema.Array(LayerSchema),
  groups: Schema.optional(Schema.Array(GroupSchema)),
});
export type Overlay = Schema.Schema.Type<typeof OverlaySchema>;
export type OverlayLayer = Schema.Schema.Type<typeof LayerSchema>;
export type LayerOf<K extends OverlayLayer["kind"]> = Extract<
  OverlayLayer,
  { readonly kind: K }
>;
export type LayerKind = OverlayLayer["kind"];
export type LayerPatch<K extends LayerKind = LayerKind> = {
  [P in K]: Partial<Omit<LayerOf<P>, "id" | "kind">>;
}[K];
export type LayerEdit = {
  [K in LayerKind]: { id: string; kind: K; patch: LayerPatch<K> };
}[LayerKind];

export const layerLimits = {
  count: 80,
  groups: 40,
  x: { min: -1920, max: 3840 },
  y: { min: -1080, max: 2160 },
  width: { min: 1, max: 3840 },
  height: { min: 1, max: 2160 },
  fontSize: { min: 8, max: 300 },
  radius: { min: 0, max: 1000 },
  opacity: { min: 0, max: 1 },
} as const;

export function withinLayerLimits(
  key: Exclude<keyof typeof layerLimits, "count" | "groups">,
  value: number,
) {
  return value >= layerLimits[key].min && value <= layerLimits[key].max;
}

export type LayerStylePatch = Partial<
  Pick<
    OverlayLayer,
    | "x"
    | "y"
    | "width"
    | "height"
    | "color"
    | "fill"
    | "fontSize"
    | "radius"
    | "opacity"
    | "fit"
    | "animation"
    | "motion"
  >
>;
export type LayerCreation = {
  [K in OverlayLayer["kind"]]: Partial<Omit<LayerOf<K>, "kind" | "plugin">> &
    (K extends "rect" ? { kind?: K } : { kind: K }) &
    (K extends "plugin" ? Pick<LayerOf<K>, "plugin"> : { plugin?: never });
}[OverlayLayer["kind"]];
export type Revision = Schema.Schema.Type<typeof ProtocolTypes.RevisionSchema>;
export type RevisionSummary = Schema.Schema.Type<
  typeof ProtocolTypes.RevisionSummarySchema
>;
export type OverlaySummary = Schema.Schema.Type<
  typeof ProtocolTypes.OverlaySummarySchema
>;
export type OverlayOutput = {
  published: Overlay | null;
  revision: number;
  version: number;
};
export type ObsPlacement = Schema.Schema.Type<
  typeof ProtocolTypes.ObsPlacementSchema
>;
export type ObsOverlaySource = {
  inputName: string;
  overlayId: string | null;
  hostId: string | null;
  scenes: string[];
  placements?: ObsPlacement[];
};
export type ObsState = {
  sceneSaveFailed?: boolean;
  connected: boolean;
  connectionToken: string | null;
  version: string;
  error: string | null;
  scenes: string[];
  currentScene: string;
  inputs: { name: string; muted: boolean; volume: number }[];
  streaming: boolean;
  recording: boolean;
  recordingPaused: boolean;
  replayActive: boolean;
  fps: number;
  cpu: number;
  availableRequests: string[];
  sourceCount?: number;
  sources?: { inputUuid: string; inputName: string }[];
  streamDurationMs?: number;
  streamSessionId?: string;
  streamObservationId?: string;
  droppedFrames?: number;
  totalFrames?: number;
  overlaySources?: ObsOverlaySource[];
};
export type Snapshot = Schema.Schema.Type<typeof ProtocolTypes.SnapshotSchema>;
export const SessionSchema = Schema.Struct({
  url: Schema.String,
  token: Schema.String,
  name: Schema.String,
});
export type Session = typeof SessionSchema.Type;
export const decodeSession = Schema.decodeUnknownSync(SessionSchema);
export const emptyObs: ObsState = {
  connected: false,
  connectionToken: null,
  version: "",
  error: null,
  scenes: [],
  currentScene: "",
  inputs: [],
  streaming: false,
  recording: false,
  recordingPaused: false,
  replayActive: false,
  fps: 0,
  cpu: 0,
  availableRequests: [],
};
export function layer<const V extends LayerCreation>(
  id: string,
  values: V,
): LayerOf<
  V extends { kind: infer K extends OverlayLayer["kind"] } ? K : "rect"
>;
export function layer(
  id: string,
  values?: Extract<LayerCreation, { kind?: "rect" }>,
): LayerOf<"rect">;
export function layer(id: string, values: LayerCreation): OverlayLayer;
export function layer(id: string, values: LayerCreation = {}): OverlayLayer {
  return Schema.decodeUnknownSync(LayerSchema)({
    id,
    name: id,
    kind: "rect",
    x: 0,
    y: 0,
    width: 200,
    height: 100,
    text: "",
    color: "#f4f4f5",
    fill: values.kind === "alert" ? "transparent" : "#18181b",
    fontSize: 32,
    radius: 0,
    opacity: 1,
    visible: true,
    animation: "none",
    ...(values.kind === "supporters"
      ? { supporters: { display: "recent" } }
      : {}),
    ...(values.kind === "counter" ? { counter: { initial: 0, step: 1 } } : {}),
    ...(values.kind === "timer"
      ? { timer: { minutes: 20, perSubscription: 0 } }
      : {}),
    ...(values.kind === "obs-source"
      ? {
          fit: "contain" as const,
          obsSource: {
            inputUuid: "",
            inputName: "",
            crop: { left: 0, top: 0, right: 0, bottom: 0 },
          },
        }
      : {}),
    ...values,
  });
}
export function validateImageSource(source: string) {
  if (
    source &&
    !/^asset:[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
      source,
    ) &&
    !/^\/media\/[a-zA-Z0-9_-]+\.(gif|png|webp|jpg)$/.test(source)
  ) {
    let url: URL;
    try {
      url = new URL(source);
    } catch {
      throw new Error("Image source must be an absolute HTTP(S) URL");
    }
    if (
      !["https:", "http:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      source.length > 4096
    )
      throw new Error(
        "Image source must be an HTTP(S) URL without credentials",
      );
  }
}
export function validateOverlay(input: unknown): Overlay {
  if (
    input &&
    typeof input === "object" &&
    "layers" in input &&
    Array.isArray(input.layers)
  ) {
    input = {
      ...input,
      layers: input.layers.map((layer: unknown) => {
        if (!layer || typeof layer !== "object") return layer;
        const copy = { ...layer } as Record<string, unknown>;
        if (
          copy.kind === "obs-source" &&
          (copy.animation !== "none" ||
            copy.motion !== undefined ||
            copy.opacity !== 1 ||
            copy.radius !== 0)
        )
          throw new Error(
            "Sources do not support animation, opacity, or rounded corners yet",
          );
        if (copy.chat && typeof copy.chat === "object")
          copy.chat = { ...defaultChatSettings(), ...copy.chat };
        return copy;
      }),
    };
  }
  return validateDecodedOverlay(Schema.decodeUnknownSync(OverlaySchema)(input));
}

const color = /^(#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?|transparent)$/;

/** Apply the same semantic rules to a single inspector edit and a decoded document. */
export function validateDecodedLayer(l: OverlayLayer): void {
  if (l.kind === "obs-source") {
    if (
      l.obsSource.inputUuid.length > 100 ||
      l.obsSource.inputName.length > 200
    )
      throw new Error("Invalid source identity");
    if (
      Object.values(l.obsSource.crop).some(
        (n) => !Number.isSafeInteger(n) || n < 0 || n > 16384,
      )
    )
      throw new Error("Crop must use nonnegative whole pixels up to 16384");
  }
  if (l.plugin) {
    parsePluginManifest(l.plugin.manifest);
    if (
      !l.plugin.manifest.components.some(
        (component) => component.id === l.plugin!.componentId,
      )
    )
      throw new Error("Plugin component is missing from the package snapshot");
  }
  if (l.chat) {
    validateChatSettings(l.chat);
  }
  if (l.binding) {
    parseExpression(l.binding.expression);
    if (
      l.binding.target !== undefined &&
      (!Number.isFinite(l.binding.target) ||
        l.binding.target <= 0 ||
        l.binding.target > 1000000000)
    )
      throw new Error("Variable goal targets must be positive");
    if (l.kind === "progress" && l.binding.target === undefined)
      throw new Error("Progress variables require a target");
  }
  if (l.alert) {
    validateAlertSettings(l.alert);
    if (
      !Number.isFinite(l.alert.holdMs) ||
      l.alert.holdMs < 500 ||
      l.alert.holdMs > 20000
    )
      throw new Error("Invalid alert settings");
    if (l.alert.tier !== undefined && l.alert.platform !== "twitch")
      throw new Error("Subscription tiers require the Twitch platform filter");
    if (
      l.alert.tier !== undefined &&
      !["all", "subscription", "resub", "gift", "gift_received"].includes(
        l.alert.event,
      )
    )
      throw new Error("Subscription tiers only apply to subscription alerts");
    if (
      l.alert.confetti &&
      (l.opacity !== 1 ||
        (l.motion &&
          (l.motion.iterations !== 1 ||
            l.motion.direction !== "normal" ||
            l.motion.keyframes.at(-1)?.opacity !== 1)))
    )
      throw new Error(
        "Confetti requires a single forward entrance ending fully opaque",
      );
  }
  if (
    l.fontAsset &&
    !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
      l.fontAsset,
    )
  )
    throw new Error("Choose a font from the design assets");
  if (l.source) validateImageSource(l.source);
  if (l.motion) {
    const m = l.motion;
    if (
      ![m.duration, m.delay, m.iterations].every(Number.isFinite) ||
      m.duration < 16 ||
      m.duration > 600000 ||
      m.delay < 0 ||
      m.delay > 600000 ||
      !Number.isInteger(m.iterations) ||
      m.iterations < 0 ||
      m.iterations > 1000
    )
      throw new Error("Invalid animation timing");
    if (m.keyframes.length < 2 || m.keyframes.length > 32)
      throw new Error("Use 2–32 keyframes");
    let previous = -1;
    for (const f of m.keyframes) {
      if (
        !Object.values(f).every(Number.isFinite) ||
        f.offset < 0 ||
        f.offset > 1 ||
        f.offset <= previous ||
        Math.abs(f.x) > 3840 ||
        Math.abs(f.y) > 2160 ||
        f.scale < 0 ||
        f.scale > 10 ||
        Math.abs(f.rotate) > 36000 ||
        f.opacity < 0 ||
        f.opacity > 1
      )
        throw new Error("Invalid animation keyframe");
      previous = f.offset;
    }
    if (m.keyframes[0].offset !== 0 || m.keyframes.at(-1)!.offset !== 1)
      throw new Error("Keyframes must start at 0 and end at 1");
  }
  if (!color.test(l.color) || !color.test(l.fill))
    throw new Error("Invalid layer color");
  if (l.text.length > 2000 || l.name.length > 120)
    throw new Error("Layer text is too long");
  for (const key of [
    "x",
    "y",
    "width",
    "height",
    "fontSize",
    "radius",
    "opacity",
  ] as const) {
    if (!Number.isFinite(l[key]))
      throw new Error("Layer values must be finite");
    if (!withinLayerLimits(key, l[key]))
      throw new Error("Layer values are outside canvas limits");
  }
}

/** Semantic validation for documents already decoded at the protocol boundary. */
export function validateDecodedOverlay(value: Overlay): Overlay {
  if (
    !value.id ||
    value.id.length > 100 ||
    value.name.length > 120 ||
    value.layers.length > layerLimits.count
  )
    throw new Error("Overlay exceeds document limits");
  if (value.width !== 1920 || value.height !== 1080)
    throw new Error("Overlays use a 1920 × 1080 canvas");
  if (!color.test(value.background))
    throw new Error("Use hex colors or transparent");
  const ids = new Set<string>();
  for (const l of value.layers) {
    if (!l.id || l.id.length > 100 || ids.has(l.id))
      throw new Error("Layer IDs must be unique");
    ids.add(l.id);
    validateDecodedLayer(l);
  }
  const groupIds = new Set<string>();
  if ((value.groups?.length ?? 0) > layerLimits.groups)
    throw new Error("An overlay supports up to 40 groups");
  for (const group of value.groups ?? []) {
    if (
      !group.id ||
      group.id.length > 100 ||
      ids.has(group.id) ||
      groupIds.has(group.id)
    )
      throw new Error("Group IDs must be unique and distinct from layers");
    if (!group.name.trim() || group.name.length > 120)
      throw new Error("Use a group name of 1–120 characters");
    groupIds.add(group.id);
    const indexes = value.layers.flatMap((l, i) =>
      l.groupId === group.id ? [i] : [],
    );
    if (!indexes.length)
      throw new Error("Groups must contain at least one layer");
    if (indexes.at(-1)! - indexes[0] + 1 !== indexes.length)
      throw new Error("Group layers must stay together in the stack");
  }
  for (const l of value.layers)
    if (l.groupId !== undefined && !groupIds.has(l.groupId))
      throw new Error("Layer references a missing group");
  return value;
}
export type AccountProvider = "twitch" | "youtube" | "kick";
export type AccountConnection = {
  provider: AccountProvider;
  configured: boolean;
  setupHint: string | null;
  status:
    | "disconnected"
    | "authorizing"
    | "connected"
    | "reconnecting"
    | "auth-required"
    | "error";
  accountId: string | null;
  displayName: string | null;
  connectedAt: number | null;
  scopes: string[];
  error: string | null;
  events: "offline" | "connecting" | "listening" | "waiting" | "degraded";
  eventError: string | null;
  chatSourceError?: string | null;
  emoteEvents?: TwitchEmoteObservations;
};
export type TwitchBotStatus = AccountConnection & {
  provider: "twitch";
  whisperEvents: TwitchBotWhisperEvents;
};
/** A separately authenticated writer; it does not own an event feed. */
export type KickBotStatus = AccountConnection & {
  provider: "kick";
  events: "offline";
  eventError: null;
};
export type YoutubeBotStatus = AccountConnection & {
  provider: "youtube";
  events: "offline";
  eventError: null;
};
export type AccountLogin = {
  url: string;
  userCode?: string;
  expiresAt: number;
};

export * from "../broadcast/live";

export * from "../media/alert-catalog";
export * from "../media/custom-alerts";

export * from "../media/alert-providers";
