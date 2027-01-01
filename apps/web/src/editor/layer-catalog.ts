import {
  layer,
  defaultChatSettings,
  type OverlayLayer,
  type LayerOf,
  type LayerCreation,
  pluginSnapshot,
  type PluginManifest,
} from "@stream3/contracts";
import { celebratingCatAlert } from "./model";

export type LayerChoice = Exclude<OverlayLayer["kind"], "plugin"> | "cat-alert";
type LayerDefinition<K extends OverlayLayer["kind"] = OverlayLayer["kind"]> = {
  label: string;
  description: string;
  create: (id: string) => LayerOf<K>;
};
const define = <K extends Exclude<OverlayLayer["kind"], "plugin">>(
  kind: K,
  label: string,
  description: string,
  defaults: () => Partial<
    Omit<LayerOf<NoInfer<K>>, "kind" | "id">
  > = () => ({}),
): LayerDefinition<K> => ({
  label,
  description,
  create: (id) =>
    layer(id, {
      kind,
      name: label,
      x: 100,
      y: 100,
      width: 400,
      height: 200,
      ...defaults(),
    } as LayerCreation) as LayerOf<K>,
});
/** Creation menus and factories share one exhaustive catalog. Mutable defaults are fresh per layer. */
const catalog = {
  "obs-source": define(
    "obs-source",
    "Capture source",
    "Create or choose a screen, game, camera or media source",
    () => ({ width: 640, height: 360, fill: "transparent" }),
  ),
  text: define("text", "Text", "Titles and labels", () => ({
    text: "YOUR TEXT",
    width: 700,
    height: 100,
    fontSize: 64,
    fill: "transparent",
  })),
  image: define(
    "image",
    "Image / GIF",
    "Design assets or an image URL",
    () => ({
      fill: "transparent",
      fit: "contain",
    }),
  ),
  chat: define(
    "chat",
    "Live chat",
    "Twitch, YouTube and Kick messages",
    () => ({
      width: 480,
      height: 640,
      fontSize: 24,
      radius: 8,
      fill: "transparent",
      chat: defaultChatSettings(),
    }),
  ),
  rect: define("rect", "Rectangle", "Backgrounds and blocks", () => ({
    radius: 12,
  })),
  ellipse: define("ellipse", "Ellipse", "Circles and ovals", () => ({
    width: 240,
    height: 240,
  })),
  frame: define("frame", "Frame", "Outline for a capture source", () => ({
    width: 640,
    height: 360,
    fill: "transparent",
  })),
  progress: define("progress", "Progress bar", "Goals and milestones", () => ({
    height: 60,
    text: "{current} / {target} members",
    radius: 8,
    binding: { expression: "members", target: 100 },
  })),
  supporters: define(
    "supporters",
    "Supporters",
    "Latest supporter or five recent events",
    () => ({
      width: 460,
      height: 230,
      fontSize: 25,
      radius: 12,
      fill: "#18181bd9",
    }),
  ),
  counter: define("counter", "Counter", "Change the count from Live", () => ({
    width: 340,
    height: 90,
    text: "Wins",
    fontSize: 48,
    radius: 12,
    fill: "#18181bd9",
  })),
  timer: define(
    "timer",
    "Countdown",
    "Timer with optional subathon bonuses",
    () => ({
      width: 360,
      height: 90,
      fontSize: 48,
      radius: 12,
      fill: "#18181bd9",
    }),
  ),
  alert: define(
    "alert",
    "Alert",
    "Follow, subscription and tip events",
    () => ({
      text: "Thanks, {name}!",
      fill: "transparent",
      alert: { event: "all", confetti: false, holdMs: 4500 },
    }),
  ),
  "cat-alert": {
    label: "Cat subscription alert",
    description: "Animated cat with confetti",
    create: celebratingCatAlert,
  },
} satisfies {
  [K in LayerChoice]: LayerDefinition<K extends "cat-alert" ? "alert" : K>;
};
export const layerChoices = Object.entries(catalog).map(
  ([kind, { label, description }]) => ({
    kind: kind as LayerChoice,
    label,
    description,
  }),
);
export function createEditorLayer<K extends LayerChoice>(
  kind: K,
  id: string,
): LayerOf<K extends "cat-alert" ? "alert" : K>;
export function createEditorLayer(kind: LayerChoice, id: string): OverlayLayer {
  return catalog[kind].create(id);
}

export function createPluginLayer(
  manifest: PluginManifest,
  componentId: string,
  id: string,
): LayerOf<"plugin"> {
  const component = manifest.components.find((item) => item.id === componentId);
  if (!component) throw new Error("Component not found in package");
  return layer(id, {
    kind: "plugin",
    name: component.name,
    x: 100,
    y: 100,
    width: component.size?.width ?? 700,
    height: component.size?.height ?? 100,
    fill: "transparent",
    plugin: {
      manifest: pluginSnapshot(manifest, componentId),
      componentId,
    },
  });
}
