import {
  defaultObsSourceFraming,
  obsSourceGeometry,
  type ApiOutput,
  type OverlayLayer,
} from "@stream3/contracts";

export type SourceFrame = ApiOutput<"/api/obs/source-preview">;
export type SourcePreview =
  | { status: "ready"; frame: SourceFrame }
  | { status: "error"; message: string };

export function sourceCrop(
  frame: Pick<SourceFrame, "width" | "height">,
  crop: Extract<OverlayLayer, { kind: "obs-source" }>["obsSource"]["crop"],
) {
  const width = frame.width - crop.left - crop.right;
  const height = frame.height - crop.top - crop.bottom;
  if (width <= 0 || height <= 0) return undefined;
  return {
    width: (100 * frame.width) / width,
    height: (100 * frame.height) / height,
    left: (-100 * crop.left) / width,
    top: (-100 * crop.top) / height,
  };
}

/** Fit the already-cropped source; its viewport clips discarded pixels even in letterbox gaps. */
export function sourceViewport(
  frame: Pick<SourceFrame, "width" | "height">,
  layer: Extract<OverlayLayer, { kind: "obs-source" }>,
) {
  const geometry = obsSourceGeometry(frame, layer, defaultObsSourceFraming);
  if (!geometry) return { width: 0, height: 0, left: 0, top: 0 };
  return {
    width: (100 * geometry.imageWidth) / layer.width,
    height: (100 * geometry.imageHeight) / layer.height,
    left: (100 * geometry.x) / layer.width,
    top: (100 * geometry.y) / layer.height,
  };
}

export type SourceLayer = Extract<OverlayLayer, { kind: "obs-source" }>;
export type SourceSize = { width: number; height: number };
export type SourceFraming = NonNullable<SourceLayer["obsSource"]["framing"]>;
export const defaultSourceFraming = defaultObsSourceFraming;

/** Viewport as fractions of the manually cropped feed, before native pixel snapping. */
export function sourceFramingWindow(frame: SourceSize, layer: SourceLayer) {
  const geometry = obsSourceGeometry(frame, layer);
  if (!geometry) return undefined;
  const { width, height, imageWidth, imageHeight } = geometry;
  const framing = layer.obsSource.framing ?? defaultSourceFraming;
  const w = Math.min(1, layer.width / imageWidth),
    h = Math.min(1, layer.height / imageHeight);
  return {
    width,
    height,
    w,
    h,
    x: ((1 - w) * framing.horizontal) / 100,
    y: ((1 - h) * framing.vertical) / 100,
    imageWidth,
    imageHeight,
  };
}

export function panSourceFraming(
  layer: SourceLayer,
  frame: SourceSize,
  dx: number,
  dy: number,
  mode: "feed" | "map",
) {
  const framing = layer.obsSource.framing ?? defaultSourceFraming;
  const view = sourceFramingWindow(frame, layer);
  if (!view) return framing;
  const horizontal =
    mode === "feed"
      ? (layer.width - view.imageWidth) / layer.width
      : 1 - view.w;
  const vertical =
    mode === "feed"
      ? (layer.height - view.imageHeight) / layer.height
      : 1 - view.h;
  const clamp = (n: number) => Math.max(0, Math.min(100, n));
  return {
    ...framing,
    horizontal:
      Math.abs(horizontal) < 1e-9
        ? framing.horizontal
        : clamp(framing.horizontal + (dx / horizontal) * 100),
    vertical:
      Math.abs(vertical) < 1e-9
        ? framing.vertical
        : clamp(framing.vertical + (dy / vertical) * 100),
  };
}
