import { isStudioApp } from "../integrations/integrations";
import * as Schema from "effect/Schema";
import { catalogProperty, defineCatalog } from "./automation-catalog-core";
import type { AutomationRuntimeFields } from "./automation-value";

const draftText = Schema.String.check(Schema.isMaxLength(200));
const draftMessage = Schema.String.check(Schema.isMaxLength(2000));
const text = draftText.check(Schema.isMinLength(1));
const message = draftMessage.check(Schema.isMinLength(1));
const state = Schema.Literals(["on", "off", "toggle"]);
const channel = { channelId: text };
const menu = { ...channel, menuId: text };
const goal = { ...channel, goalId: text };
const positive = Schema.Int.check(
  Schema.isBetween({ minimum: 1, maximum: 2147483647 }),
);
const display = Schema.Literals(["any", "horizontal", "vertical"]);
const item = { scene: text, display, source: text };
const sourceInfo = Schema.Struct({
  id: text,
  sourceId: text,
  name: text,
  visible: Schema.Boolean,
  parentId: Schema.NullOr(text),
  display: Schema.NullOr(Schema.Literals(["horizontal", "vertical"])),
});
const sourcesPage = Schema.Struct({
  total: Schema.Int,
  sources: Schema.Array(sourceInfo).check(Schema.isMaxLength(50)),
});
const group = { scene: text, display, group: text };
const groupTarget = {
  scene: "Main",
  display: "any",
  group: "Cameras",
} as const;
const filterPage = Schema.Struct({
  total: Schema.Int,
  filters: Schema.Array(
    Schema.Struct({ name: text, type: text, enabled: Schema.Boolean }),
  ).check(Schema.isMaxLength(50)),
});
const tipKey = {
  ...channel,
  matchBy: Schema.Literals(["id", "title"]),
  itemKey: text,
};
const sampleKey = {
  channelId: "channel",
  matchBy: "id",
  itemKey: "item",
} as const;
const tipCount = Schema.Struct({ count: Schema.Int, tokens: Schema.Int });
const zeroTips = { count: 0, tokens: 0 };
const read = { effect: "read", retry: "safe" } as const;
const write = { effect: "write", retry: "never" } as const;
const acknowledged = Schema.Struct({ acknowledged: Schema.Boolean });
const done = { acknowledged: false };
const sceneInfo = Schema.Struct({ id: text, name: text });
const sampleScene = { id: "main", name: "Main" };
const status = Schema.Struct({
  streaming: Schema.String,
  recording: Schema.String,
});
const idle = { streaming: "offline", recording: "offline" };
const page = Schema.Struct({
  names: Schema.Array(text).check(Schema.isMaxLength(20)),
  nextPage: Schema.NullOr(positive),
});
const tips = Schema.Struct({
  id: text,
  title: Schema.String,
  active: Schema.Boolean,
  amount: Schema.optional(Schema.Int),
  current: Schema.optional(Schema.Int),
  subscriberOnly: Schema.optional(Schema.Boolean),
  items: Schema.Array(
    Schema.Struct({
      id: text,
      title: Schema.String,
      amount: Schema.Number,
      active: Schema.optional(Schema.Boolean),
      cooldown: Schema.optional(Schema.Int),
      singleUse: Schema.optional(Schema.Boolean),
      position: Schema.optional(Schema.Int),
    }),
  ).check(Schema.isMaxLength(20)),
  total: Schema.Int,
});
const tipPreview = {
  id: "preview",
  title: "",
  active: false,
  items: [],
  total: 0,
};
const flip = Schema.Struct({ enabled: Schema.Boolean });
const user = { ...channel, username: text };
const byMessage = { ...channel, messageId: text };
const account = { channelId: "channel" };
const target = { scene: "Main", source: "Camera", display: "any" } as const;
function operation<
  const K extends string,
  const F extends Schema.Struct.Fields,
  O extends Schema.Top,
>(
  type: K,
  label: string,
  fields: F,
  defaults: Schema.Struct.Type<F>,
  output: O,
  preview: O["Type"] & AutomationRuntimeFields,
  policy: typeof read | typeof write,
) {
  // A text field may be cleared while editing. The two relaxed schemas
  // preserve the same TypeScript type and retain their length ceilings.
  const editing = Object.fromEntries(
    Object.entries(fields).map(([key, field]) => [
      key,
      key === "meshTargets"
        ? Schema.Array(draftText).check(Schema.isMaxLength(40))
        : key === "exactName"
          ? Schema.optional(draftText)
          : field === text
            ? draftText
            : field === message
              ? draftMessage
              : field,
    ]),
  ) as F;
  return {
    label,
    draft: Schema.Struct({ type: Schema.Literal(type), ...editing }),
    input: Schema.Struct({ type: Schema.Literal(type), ...fields }),
    output,
    policy,
    preview,
    create: () => ({ type, ...defaults }),
  };
}
function change<const K extends string, const F extends Schema.Struct.Fields>(
  type: K,
  label: string,
  fields: F,
  defaults: Schema.Struct.Type<F>,
) {
  return operation(type, label, fields, defaults, acknowledged, done, write);
}
export function connectorProvider(type: string) {
  const prefix = type.split("-")[0]!;
  if (isStudioApp(prefix)) return prefix;
  if (prefix === "joystick") return "joysticktv";
  if (prefix === "desktop") return "streamlabs-desktop";
  throw new Error("Unknown integration operation");
}
const selection = Schema.Struct({
  id: text,
  name: draftText,
  active: Schema.Boolean,
});
const inventory = Schema.Struct({
  selectedId: Schema.optional(text),
  total: Schema.Int,
  items: Schema.Array(selection).check(Schema.isMaxLength(20)),
});
function discover<const K extends string, const F extends Schema.Struct.Fields>(
  type: K,
  label: string,
  fields: F,
  defaults: Schema.Struct.Type<F>,
) {
  const exactName = Schema.optional(text);
  return operation(
    type,
    label,
    { ...fields, page: positive, exactName },
    { ...defaults, page: 1 } as Schema.Struct.Type<
      F & {
        readonly page: typeof positive;
        readonly exactName: typeof exactName;
      }
    >,
    inventory,
    { total: 0, items: [] },
    read,
  );
}
const model = { modelId: text };
const xy = { min: -1000, max: 1000, step: 0.01 };
const byte = { min: 0, max: 255, step: 1 };
const avatarBounds = {
  positionX: xy,
  positionY: xy,
  rotation: { min: -360, max: 360, step: 0.01 },
  size: { min: -100, max: 100, step: 0.01 },
  timeInSeconds: { min: 0, max: 2, step: 0.01 },
  colorR: byte,
  colorG: byte,
  colorB: byte,
  colorA: byte,
  lightingMix: { min: 0, max: 1, step: 0.01 },
  fadeTime: { min: 0, max: 2, step: 0.01 },
};
export function connectorNumberBounds(key: string) {
  if (Object.hasOwn(avatarBounds, key))
    return avatarBounds[key as keyof typeof avatarBounds];
  return key === "degrees"
    ? { min: -360, max: 360, step: 1 }
    : { min: 1, max: 2147483647, step: 1 };
}
function coordinate(key: keyof typeof avatarBounds) {
  const { min: minimum, max: maximum, step } = avatarBounds[key];
  return (step === 1 ? Schema.Int : Schema.Number).check(
    Schema.isBetween({ minimum, maximum }),
  );
}
const position = {
  positionX: coordinate("positionX"),
  positionY: coordinate("positionY"),
  rotation: coordinate("rotation"),
  size: coordinate("size"),
};
const center = { positionX: 0, positionY: 0, rotation: 0, size: 0 };
const avatar = { modelId: "model" };
const scene = { sceneId: text };
const mainScene = { sceneId: "scene" };
const layer = { ...scene, layerId: text };
const layerTarget = { ...mainScene, layerId: "layer" };
const tint = {
  ...model,
  colorR: coordinate("colorR"),
  colorG: coordinate("colorG"),
  colorB: coordinate("colorB"),
  colorA: coordinate("colorA"),
  lightingMix: coordinate("lightingMix"),
};
const white = {
  ...avatar,
  colorR: 255,
  colorG: 255,
  colorB: 255,
  colorA: 255,
  lightingMix: 1,
};
const tintOutput = Schema.Struct({ matchedArtMeshes: Schema.Int });
const switches = Schema.Literals([
  "voice",
  "monitor",
  "background",
  "microphone",
  "soundboard",
]);
const submitted = Schema.Struct({
  submitted: Schema.Boolean,
  confirmed: Schema.Literal(false),
});
const unsent = { submitted: false, confirmed: false } as const;
const selectedVoice = Schema.Struct({ voiceId: text, previousVoiceId: text });
const initialVoice = { voiceId: "nofx", previousVoiceId: "nofx" };
const move = operation(
  "vtube-move",
  "Move avatar",
  {
    ...model,
    positionX: Schema.optional(position.positionX),
    positionY: Schema.optional(position.positionY),
    rotation: Schema.optional(position.rotation),
    size: Schema.optional(position.size),
    timeInSeconds: coordinate("timeInSeconds"),
    relative: Schema.Boolean,
  },
  { ...avatar, ...center, timeInSeconds: 0.2, relative: false },
  acknowledged,
  done,
  write,
);
export const connectorCatalog = defineCatalog({
  "vtube-current": operation(
    "vtube-current",
    "Read current avatar",
    {},
    {},
    Schema.Struct({
      modelId: draftText,
      modelName: draftText,
      loaded: Schema.Boolean,
      hasPhysicsFile: Schema.optional(Schema.Boolean),
      textureCount: Schema.optional(Schema.Int),
      textureResolution: Schema.optional(Schema.Int),
      meshCount: Schema.optional(Schema.Int),
      parameterCount: Schema.optional(Schema.Int),
    }),
    {
      modelId: "model",
      modelName: "Preview",
      loaded: true,
      hasPhysicsFile: true,
      textureCount: 1,
      textureResolution: 4096,
      meshCount: 2,
      parameterCount: 3,
    },
    read,
  ),
  "vtube-position": operation(
    "vtube-position",
    "Read avatar position",
    model,
    avatar,
    Schema.Struct({ ...model, ...position }),
    { ...avatar, ...center },
    read,
  ),
  "vtube-move": {
    ...move,
    input: move.input.check(
      Schema.makeFilter(
        (op) =>
          op.positionX !== undefined ||
          op.positionY !== undefined ||
          op.rotation !== undefined ||
          op.size !== undefined ||
          "Choose at least one avatar coordinate.",
      ),
    ),
  },
  "vtube-tint": operation(
    "vtube-tint",
    "Tint avatar",
    tint,
    white,
    tintOutput,
    { matchedArtMeshes: 1 },
    write,
  ),
  "vtube-meshes": discover("vtube-meshes", "List avatar meshes", model, avatar),
  "vtube-tags": discover("vtube-tags", "List mesh tags", model, avatar),
  "vtube-tint-meshes": operation(
    "vtube-tint-meshes",
    "Tint selected meshes",
    {
      ...tint,
      meshFilter: Schema.Literals([
        "name",
        "name-contains",
        "tag",
        "tag-contains",
        "number",
      ]),
      meshTargets: Schema.Array(text).check(
        Schema.isMinLength(1),
        Schema.isMaxLength(40),
      ),
    },
    { ...white, meshFilter: "name", meshTargets: ["ArtMesh1"] },
    tintOutput,
    { matchedArtMeshes: 1 },
    write,
  ),
  "vtube-models": discover("vtube-models", "List avatars", {}, {}),
  "vtube-load": change("vtube-load", "Load avatar", model, avatar),
  "vtube-hotkeys": discover(
    "vtube-hotkeys",
    "List avatar hotkeys",
    model,
    avatar,
  ),
  "vtube-hotkey": change(
    "vtube-hotkey",
    "Trigger avatar hotkey",
    { ...model, hotkeyId: text },
    { ...avatar, hotkeyId: "hotkey" },
  ),
  "vtube-expressions": discover(
    "vtube-expressions",
    "List expressions",
    model,
    avatar,
  ),
  "vtube-expression": change(
    "vtube-expression",
    "Set expression",
    { ...model, expressionFile: text, state, fadeTime: coordinate("fadeTime") },
    {
      ...avatar,
      expressionFile: "smile.exp3.json",
      state: "on",
      fadeTime: 0.5,
    },
  ),
  "meld-status": operation(
    "meld-status",
    "Read production state",
    {},
    {},
    Schema.Struct({
      recording: Schema.Boolean,
      streaming: Schema.Boolean,
      sceneId: Schema.String,
    }),
    { recording: false, streaming: false, sceneId: "" },
    read,
  ),
  "meld-scenes": discover("meld-scenes", "List scenes", {}, {}),
  "meld-scene": change("meld-scene", "Show scene", scene, mainScene),
  "meld-layers": discover("meld-layers", "List scene layers", scene, mainScene),
  "meld-effects": discover(
    "meld-effects",
    "List layer effects",
    layer,
    layerTarget,
  ),
  "meld-effect": change(
    "meld-effect",
    "Set layer effect",
    { ...layer, effectId: text, state },
    { ...layerTarget, effectId: "effect", state: "on" },
  ),
  "meld-layer-tracks": discover(
    "meld-layer-tracks",
    "List layer audio tracks",
    layer,
    layerTarget,
  ),
  "meld-layer-mute": change(
    "meld-layer-mute",
    "Set layer track mute",
    { ...layer, trackId: text, state },
    { ...layerTarget, trackId: "track", state: "on" },
  ),
  "meld-monitor": change(
    "meld-monitor",
    "Set audio track monitoring",
    { trackId: text, state },
    { trackId: "track", state: "on" },
  ),
  "meld-browser": change(
    "meld-browser",
    "Set browser layer URL",
    { ...layer, url: message },
    { ...layerTarget, url: "https://example.org/" },
  ),
  "meld-media": change(
    "meld-media",
    "Set media layer source",
    { ...layer, mediaSource: message },
    { ...layerTarget, mediaSource: "file:///intro.mp4" },
  ),
  "meld-text": change(
    "meld-text",
    "Set layer text",
    { ...layer, text: draftMessage },
    { ...layerTarget, text: "Live" },
  ),
  "meld-visibility": change(
    "meld-visibility",
    "Set layer visibility",
    { ...scene, layerId: text, visible: Schema.Boolean },
    { ...mainScene, layerId: "layer", visible: true },
  ),
  "meld-stream": change(
    "meld-stream",
    "Set streaming state",
    { active: Schema.Boolean },
    { active: false },
  ),
  "meld-record": change(
    "meld-record",
    "Set recording state",
    { active: Schema.Boolean },
    { active: false },
  ),
  "meld-tracks": discover("meld-tracks", "List audio tracks", {}, {}),
  "meld-mute": change(
    "meld-mute",
    "Mute audio track",
    { trackId: text, muted: Schema.Boolean },
    { trackId: "track", muted: true },
  ),
  "voicemod-voices": discover(
    "voicemod-voices",
    "List available voices",
    {},
    {},
  ),
  "voicemod-current": operation(
    "voicemod-current",
    "Read current voice",
    {},
    {},
    Schema.Struct({ voiceId: text }),
    { voiceId: "nofx" },
    read,
  ),
  "voicemod-voice": operation(
    "voicemod-voice",
    "Select voice",
    { voiceId: text, expectedVoiceId: draftText },
    { voiceId: "nofx", expectedVoiceId: "" },
    selectedVoice,
    initialVoice,
    write,
  ),
  "voicemod-random": operation(
    "voicemod-random",
    "Select random voice",
    {
      voicePool: Schema.Literals(["all", "free", "favorites", "custom"]),
      expectedVoiceId: draftText,
    },
    { voicePool: "all", expectedVoiceId: "" },
    selectedVoice,
    initialVoice,
    write,
  ),
  "voicemod-switch": operation(
    "voicemod-switch",
    "Read audio switch",
    { audioSwitch: switches },
    { audioSwitch: "voice" },
    Schema.Struct({ active: Schema.Boolean }),
    { active: false },
    read,
  ),
  "voicemod-switch-state": operation(
    "voicemod-switch-state",
    "Set audio switch",
    {
      audioSwitch: switches,
      state,
      expectedActive: Schema.optional(Schema.Boolean),
    },
    { audioSwitch: "voice", state: "on" },
    Schema.Struct({
      active: Schema.Boolean,
      previousActive: Schema.Boolean,
      changed: Schema.Boolean,
    }),
    { active: false, previousActive: false, changed: false },
    write,
  ),
  "voicemod-censor": operation(
    "voicemod-censor",
    "Set censor beep",
    { active: Schema.Boolean },
    { active: false },
    submitted,
    unsent,
    write,
  ),
  "voicemod-boards": discover("voicemod-boards", "List soundboards", {}, {}),
  "voicemod-sounds": discover(
    "voicemod-sounds",
    "List sounds",
    { boardId: text },
    { boardId: "board" },
  ),
  "voicemod-play": operation(
    "voicemod-play",
    "Play sound",
    { boardId: text, soundId: text },
    { boardId: "board", soundId: "sound" },
    submitted,
    unsent,
    write,
  ),
  "voicemod-stop": operation(
    "voicemod-stop",
    "Stop all sounds",
    {},
    {},
    submitted,
    unsent,
    write,
  ),
  "speakerbot-speak": change(
    "speakerbot-speak",
    "Speak with voice alias",
    { voice: text, message, badWordFilter: Schema.Boolean },
    { voice: "EventVoice", message: "Hello", badWordFilter: true },
  ),
  "speakerbot-stop": change("speakerbot-stop", "Stop current speech", {}, {}),
  "speakerbot-engine": change(
    "speakerbot-engine",
    "Set speech engine",
    { active: Schema.Boolean },
    { active: true },
  ),
  "speakerbot-events": change(
    "speakerbot-events",
    "Speak events",
    { active: Schema.Boolean },
    { active: true },
  ),
  "speakerbot-mode": change(
    "speakerbot-mode",
    "Choose speaking mode",
    { speakingMode: Schema.Literals(["all", "command"]) },
    { speakingMode: "all" },
  ),
  "speakerbot-pause": change("speakerbot-pause", "Pause queue", {}, {}),
  "speakerbot-resume": change("speakerbot-resume", "Resume queue", {}, {}),
  "speakerbot-clear": change(
    "speakerbot-clear",
    "Clear pending speech",
    {},
    {},
  ),
  "desktop-status": operation(
    "desktop-status",
    "Read output state",
    {},
    {},
    status,
    idle,
    read,
  ),
  "desktop-stream": operation(
    "desktop-stream",
    "Set streaming state",
    { active: Schema.Boolean },
    { active: false },
    status,
    idle,
    write,
  ),
  "desktop-record": operation(
    "desktop-record",
    "Set recording state",
    { active: Schema.Boolean },
    { active: false },
    status,
    idle,
    write,
  ),
  "desktop-scene": operation(
    "desktop-scene",
    "Read active scene",
    {},
    {},
    sceneInfo,
    sampleScene,
    read,
  ),
  "desktop-scene-set": operation(
    "desktop-scene-set",
    "Switch scene",
    { scene: text },
    { scene: "Main" },
    sceneInfo,
    sampleScene,
    write,
  ),
  "desktop-scenes": operation(
    "desktop-scenes",
    "List scenes",
    { page: positive },
    { page: 1 },
    Schema.Struct({
      total: Schema.Int,
      scenes: Schema.Array(sceneInfo).check(Schema.isMaxLength(50)),
    }),
    { total: 0, scenes: [] },
    read,
  ),
  "desktop-sources": operation(
    "desktop-sources",
    "List scene sources",
    { scene: text, display, page: positive },
    { scene: "Main", display: "any", page: 1 },
    sourcesPage,
    { total: 0, sources: [] },
    read,
  ),
  "desktop-groups": operation(
    "desktop-groups",
    "List scene groups",
    { scene: text, page: positive },
    { scene: "Main", page: 1 },
    Schema.Struct({
      total: Schema.Int,
      groups: Schema.Array(
        Schema.Struct({ id: text, name: text, parentId: Schema.NullOr(text) }),
      ).check(Schema.isMaxLength(50)),
    }),
    { total: 0, groups: [] },
    read,
  ),
  "desktop-group-sources": operation(
    "desktop-group-sources",
    "List sources in group",
    { ...group, page: positive },
    { ...groupTarget, page: 1 },
    sourcesPage,
    { total: 0, sources: [] },
    read,
  ),
  "desktop-group-visibility": operation(
    "desktop-group-visibility",
    "Set group visibility",
    { ...group, mode: Schema.Literals(["show", "hide", "random"]) },
    { ...groupTarget, mode: "hide" },
    Schema.Struct({ affected: Schema.Int, chosenId: Schema.NullOr(text) }),
    { affected: 0, chosenId: null },
    write,
  ),
  "desktop-capabilities": operation(
    "desktop-capabilities",
    "Check filter and recording support",
    {},
    {},
    Schema.Struct({
      readFilters: Schema.NullOr(Schema.Boolean),
      setFilterVisibility: Schema.NullOr(Schema.Boolean),
      pauseRecording: Schema.NullOr(Schema.Boolean),
      resumeRecording: Schema.NullOr(Schema.Boolean),
    }),
    {
      readFilters: null,
      setFilterVisibility: null,
      pauseRecording: null,
      resumeRecording: null,
    },
    read,
  ),
  "desktop-scene-filters": operation(
    "desktop-scene-filters",
    "List scene filters",
    { scene: text, page: positive },
    { scene: "Main", page: 1 },
    filterPage,
    { total: 0, filters: [] },
    read,
  ),
  "desktop-scene-filter-state": operation(
    "desktop-scene-filter-state",
    "Read scene filter state",
    { scene: text, filter: text },
    { scene: "Main", filter: "Crop" },
    flip,
    { enabled: false },
    read,
  ),
  "desktop-scene-filter": operation(
    "desktop-scene-filter",
    "Set scene filter state",
    { scene: text, filter: text, state },
    { scene: "Main", filter: "Crop", state: "on" },
    flip,
    { enabled: false },
    write,
  ),
  "desktop-scene-random-filter": operation(
    "desktop-scene-random-filter",
    "Set a random scene filter",
    { scene: text, state },
    { scene: "Main", state: "on" },
    Schema.Struct({ filter: text, enabled: Schema.Boolean }),
    { filter: "Crop", enabled: false },
    write,
  ),
  "desktop-filters": operation(
    "desktop-filters",
    "List source filters",
    { ...item, page: positive },
    { ...target, page: 1 },
    filterPage,
    { total: 0, filters: [] },
    read,
  ),
  "desktop-filter-state": operation(
    "desktop-filter-state",
    "Read source filter state",
    { ...item, filter: text },
    { ...target, filter: "Crop" },
    flip,
    { enabled: false },
    read,
  ),
  "desktop-filter": operation(
    "desktop-filter",
    "Set source filter state",
    { ...item, filter: text, state },
    { ...target, filter: "Crop", state: "on" },
    flip,
    { enabled: false },
    write,
  ),
  "desktop-random-filter": operation(
    "desktop-random-filter",
    "Set a random source filter",
    { ...item, state },
    { ...target, state: "on" },
    Schema.Struct({ filter: text, enabled: Schema.Boolean }),
    { filter: "Crop", enabled: false },
    write,
  ),
  "desktop-record-pause": operation(
    "desktop-record-pause",
    "Pause or resume recording",
    { paused: Schema.Boolean },
    { paused: true },
    status,
    { streaming: "offline", recording: "paused" },
    write,
  ),
  "desktop-visible": operation(
    "desktop-visible",
    "Read source visibility",
    item,
    target,
    flip,
    { enabled: false },
    read,
  ),
  "desktop-visibility": operation(
    "desktop-visibility",
    "Set source visibility",
    { ...item, state },
    { ...target, state: "on" },
    flip,
    { enabled: false },
    write,
  ),
  "desktop-mute": operation(
    "desktop-mute",
    "Set mute state",
    { source: text, state },
    { source: "Mic", state: "on" },
    flip,
    { enabled: false },
    write,
  ),
  "desktop-flip": change(
    "desktop-flip",
    "Flip source",
    { ...item, axis: Schema.Literals(["horizontal", "vertical"]) },
    { ...target, axis: "horizontal" },
  ),
  "desktop-rotate": change(
    "desktop-rotate",
    "Rotate source",
    {
      ...item,
      degrees: Schema.Number.check(
        Schema.isBetween({ minimum: -360, maximum: 360 }),
      ),
    },
    { ...target, degrees: 90 },
  ),
  "desktop-browser": change(
    "desktop-browser",
    "Set browser source URL",
    { source: text, url: message },
    { source: "Browser", url: "https://example.org/" },
  ),
  "desktop-text": change(
    "desktop-text",
    "Set text source",
    { source: text, text: message },
    { source: "Text", text: "Live" },
  ),
  "joystick-identity": operation(
    "joystick-identity",
    "Read broadcaster",
    channel,
    account,
    Schema.Struct({
      channelId: text,
      username: text,
      live: Schema.Boolean,
      nickname: Schema.optional(text),
      photoUrl: Schema.optional(Schema.String),
    }),
    { channelId: "channel", username: "viewer", live: false },
    read,
  ),
  "joystick-stream": operation(
    "joystick-stream",
    "Read stream",
    channel,
    account,
    Schema.Struct({
      channelId: text,
      live: Schema.Boolean,
      title: Schema.String,
      viewers: Schema.Int,
    }),
    { channelId: "channel", live: false, title: "", viewers: 0 },
    read,
  ),
  "joystick-title": change(
    "joystick-title",
    "Set stream title",
    { ...channel, title: text },
    { ...account, title: "Live" },
  ),
  "joystick-chat": change(
    "joystick-chat",
    "Send chat message",
    { ...channel, text: message },
    { ...account, text: "Hello" },
  ),
  "joystick-whisper": change(
    "joystick-whisper",
    "Send whisper",
    { ...user, text: message },
    { ...account, username: "viewer", text: "Hello" },
  ),
  "joystick-delete": change(
    "joystick-delete",
    "Delete chat message",
    byMessage,
    { ...account, messageId: "message" },
  ),
  "joystick-mute": change("joystick-mute", "Mute message author", byMessage, {
    ...account,
    messageId: "message",
  }),
  "joystick-ban": change("joystick-ban", "Ban message author", byMessage, {
    ...account,
    messageId: "message",
  }),
  "joystick-unmute": operation(
    "joystick-unmute",
    "Request viewer unmute",
    user,
    { ...account, username: "viewer" },
    Schema.Struct({
      submitted: Schema.Boolean,
      confirmed: Schema.Literal(false),
    }),
    { submitted: false, confirmed: false },
    write,
  ),
  "joystick-goal-amount": change(
    "joystick-goal-amount",
    "Set tip goal amount",
    { ...goal, amount: positive },
    { ...account, goalId: "goal", amount: 100 },
  ),
  "joystick-item-counter": operation(
    "joystick-item-counter",
    "Read tip item totals",
    tipKey,
    sampleKey,
    tipCount,
    zeroTips,
    read,
  ),
  "joystick-item-viewer-counter": operation(
    "joystick-item-viewer-counter",
    "Read viewer tip item totals",
    { ...tipKey, viewerId: text },
    { ...sampleKey, viewerId: "viewer" },
    tipCount,
    zeroTips,
    read,
  ),
  "joystick-item-counter-reset": change(
    "joystick-item-counter-reset",
    "Reset tip item totals",
    tipKey,
    sampleKey,
  ),
  "joystick-item-viewers-reset": change(
    "joystick-item-viewers-reset",
    "Reset all viewer totals for item",
    tipKey,
    sampleKey,
  ),
  "joystick-item-viewer-reset": change(
    "joystick-item-viewer-reset",
    "Reset one viewer's item totals",
    { ...tipKey, viewerId: text },
    { ...sampleKey, viewerId: "viewer" },
  ),
  "joystick-viewer-reset": change(
    "joystick-viewer-reset",
    "Reset viewer totals across items",
    { ...channel, viewerId: text },
    { ...account, viewerId: "viewer" },
  ),
  "joystick-unban": change("joystick-unban", "Unban viewer", user, {
    ...account,
    username: "viewer",
  }),
  "joystick-moderator": change(
    "joystick-moderator",
    "Set moderator",
    { ...user, active: Schema.Boolean },
    { ...account, username: "viewer", active: true },
  ),
  "joystick-words": operation(
    "joystick-words",
    "List banned words",
    { ...channel, page: positive },
    { ...account, page: 1 },
    page,
    { names: [], nextPage: null },
    read,
  ),
  "joystick-word": change(
    "joystick-word",
    "Set banned word",
    { ...channel, word: text, active: Schema.Boolean },
    { ...account, word: "word", active: true },
  ),
  "joystick-users": operation(
    "joystick-users",
    "List users",
    {
      ...channel,
      list: Schema.Literals(["moderators", "followers", "subscribers"]),
      page: positive,
    },
    { ...account, list: "moderators", page: 1 },
    page,
    { names: [], nextPage: null },
    read,
  ),
  "joystick-menu": operation(
    "joystick-menu",
    "Read tip menu",
    { ...menu, page: positive },
    { ...account, menuId: "menu", page: 1 },
    tips,
    tipPreview,
    read,
  ),
  "joystick-menu-state": change(
    "joystick-menu-state",
    "Set tip menu state",
    { ...menu, active: Schema.Boolean },
    { ...account, menuId: "menu", active: true },
  ),
  "joystick-item-state": change(
    "joystick-item-state",
    "Set tip item state",
    { ...menu, itemId: text, active: Schema.Boolean },
    { ...account, menuId: "menu", itemId: "item", active: true },
  ),
  "joystick-item-amount": change(
    "joystick-item-amount",
    "Set tip item amount",
    { ...menu, itemId: text, amount: positive },
    { ...account, menuId: "menu", itemId: "item", amount: 10 },
  ),
  "joystick-goal": operation(
    "joystick-goal",
    "Read tip goal",
    { ...goal, page: positive },
    { ...account, goalId: "goal", page: 1 },
    tips,
    tipPreview,
    read,
  ),
  "joystick-goal-state": change(
    "joystick-goal-state",
    "Set tip goal state",
    { ...goal, active: Schema.Boolean },
    { ...account, goalId: "goal", active: true },
  ),
  "joystick-goal-reset": change("joystick-goal-reset", "Reset tip goal", goal, {
    ...account,
    goalId: "goal",
  }),
  "joystick-milestone": change(
    "joystick-milestone",
    "Set milestone amount",
    { ...goal, milestoneId: text, amount: positive },
    { ...account, goalId: "goal", milestoneId: "milestone", amount: 200 },
  ),
});
export const connectorDraftOperations = catalogProperty(
  connectorCatalog,
  "draft",
);
export const connectorOperations = catalogProperty(connectorCatalog, "input");
export function isStudioInventory(
  operation: ConnectorOperation,
): operation is Extract<
  ConnectorOperation,
  { exactName?: string; page: number }
> & { exactName?: string } {
  return Object.hasOwn(connectorOperations[operation.type].fields, "exactName");
}
export type ConnectorOperation =
  (typeof connectorOperations)[keyof typeof connectorOperations]["Type"];
export function isConnectorOperation(op: {
  type: string;
}): op is ConnectorOperation {
  return Object.hasOwn(connectorOperations, op.type);
}
export function connectorOutput(
  op: ConnectorOperation,
  capacity: boolean,
): AutomationRuntimeFields {
  const sample: AutomationRuntimeFields = connectorCatalog[op.type].preview;
  if (!capacity)
    return "exactName" in op && op.exactName
      ? { ...sample, selectedId: "preview" }
      : sample;
  const text = "x".repeat(200);
  const data = {
    id: text,
    name: text,
    visible: true,
    sourceId: text,
    parentId: text,
    display: "horizontal",
  };
  switch (op.type) {
    case "vtube-meshes":
    case "vtube-tags":
    case "meld-effects":
    case "meld-layer-tracks":
    case "voicemod-boards":
    case "voicemod-sounds":
    case "vtube-models":
    case "vtube-hotkeys":
    case "vtube-expressions":
    case "meld-scenes":
    case "meld-layers":
    case "meld-tracks":
    case "voicemod-voices":
      return {
        total: 10000,
        items: Array(20).fill({ id: text, name: text, active: false }),
        selectedId: text,
      };
    case "desktop-groups":
      return {
        total: 10000,
        groups: Array(50).fill({ id: text, name: text, parentId: text }),
      };
    case "desktop-scene-filters":
    case "desktop-filters":
      return {
        total: 10000,
        filters: Array(50).fill({ name: text, type: text, enabled: true }),
      };
    case "desktop-group-sources":
    case "desktop-sources":
      return { total: 10000, sources: Array(50).fill(data) };
    case "desktop-scenes":
      return { total: 10000, scenes: Array(50).fill({ id: text, name: text }) };
    case "joystick-identity":
      return {
        channelId: text,
        username: text,
        live: true,
        nickname: text,
        photoUrl: "x".repeat(2000),
      };
    case "joystick-stream":
      return {
        channelId: text,
        live: false,
        title: "x".repeat(2000),
        viewers: Number.MAX_SAFE_INTEGER,
      };
    case "joystick-users":
    case "joystick-words":
      return { names: Array(20).fill(text), nextPage: 2147483647 };
    case "joystick-menu":
    case "joystick-goal":
      return {
        id: text,
        title: text,
        active: true,
        amount: 2147483647,
        current: 2147483647,
        subscriberOnly: true,
        total: 10000,
        items: Array(20).fill({
          id: text,
          title: text,
          amount: 2147483647,
          active: true,
          cooldown: 2147483647,
          singleUse: true,
          position: 2147483647,
        }),
      };
    default:
      return Object.fromEntries(
        Object.entries(sample).map(([key, value]) => [
          key,
          typeof value === "string" ? text : value,
        ]),
      );
  }
}
