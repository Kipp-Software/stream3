import type { LayerKind } from "@stream3/contracts";

// The visual inspector and the CSS vocabulary must offer the same properties.
const shape = {
  font: false,
  media: false,
  color: "color",
  fill: true,
  radius: true,
} as const;
const text = { ...shape, font: true };
const image = { ...shape, media: true, color: false } as const;
export const layerAppearance = {
  "obs-source": { ...shape, color: false, fill: false, radius: false },
  rect: shape,
  ellipse: { ...shape, radius: false },
  frame: { ...shape, color: "border-color", fill: false },
  image,
  alert: { ...text, media: true },
  text,
  chat: text,
  progress: text,
  supporters: text,
  counter: text,
  timer: text,
  plugin: text,
} satisfies Record<
  LayerKind,
  {
    font: boolean;
    media: boolean;
    color: "color" | "border-color" | false;
    fill: boolean;
    radius: boolean;
  }
>;
