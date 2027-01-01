import type { Box } from "@stream3/design/geometry";

export const backdrops = [
  { value: "dark", label: "Dark" },
  { value: "light", label: "Light" },
] as const;
export type Backdrop = (typeof backdrops)[number]["value"];
export type CanvasZoom = "scene" | "selection" | "actual";

// Leave room for the label and the 26px resize targets at scene edges.
export const gutter = 16;
export const labelGutter = 32;
type Size = Pick<Box, "width" | "height">;
export function canvasView(
  viewport: Size,
  scene: Size,
  selection: Box | null,
  zoom: CanvasZoom,
) {
  const target =
    zoom !== "scene" && selection
      ? selection
      : { x: 0, y: 0, width: scene.width, height: scene.height };
  const scale =
    zoom === "actual"
      ? 1
      : Math.min(
          4,
          Math.max(1, viewport.width - gutter * 2) / target.width,
          Math.max(1, viewport.height - gutter - labelGutter) / target.height,
        );
  return {
    scale,
    left: gutter + (target.x + target.width / 2) * scale - viewport.width / 2,
    top:
      labelGutter +
      (target.y + target.height / 2) * scale -
      (viewport.height + labelGutter - gutter) / 2,
  };
}
