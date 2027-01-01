import type { Overlay, OverlayLayer } from "../editor/overlay";

/** OBS and the browser render the same bottom-to-top stack. Each source splits the graphics into a new band. */
export function obsGraphicsBands(overlay: Overlay) {
  const bands: { after: string; layers: OverlayLayer[] }[] = [
    { after: "", layers: [] },
  ];
  for (const layer of overlay.layers) {
    if (layer.kind === "obs-source")
      bands.push({ after: layer.id, layers: [] });
    else bands[bands.length - 1]!.layers.push(layer);
  }
  return bands.filter((band) => !band.after || band.layers.length);
}

export function overlayHasObsSources(overlay: Overlay) {
  return overlay.layers.some((layer) => layer.kind === "obs-source");
}

export function overlayCanvasBackground(overlay: Overlay) {
  return overlayHasObsSources(overlay) ? "transparent" : overlay.background;
}

// A manual URL omits obs-band. OBS installs an explicit empty band for the
// base renderer and a source ID for each subsequent graphics renderer.
export function obsGraphicsOverlay(overlay: Overlay, after: string | null) {
  return {
    ...overlay,
    background: after ? "transparent" : overlayCanvasBackground(overlay),
    layers:
      after === null
        ? overlay.layers.filter((layer) => layer.kind !== "obs-source")
        : (obsGraphicsBands(overlay).find((band) => band.after === after)
            ?.layers ?? []),
  };
}

export type ObsSourceLayer = Extract<OverlayLayer, { kind: "obs-source" }>;
export type ObsSourceFraming = NonNullable<
  ObsSourceLayer["obsSource"]["framing"]
>;
export const defaultObsSourceFraming: ObsSourceFraming = {
  zoom: 1,
  horizontal: 50,
  vertical: 50,
};

/** Continuous geometry shared by native framing, preview, and editor navigation. */
export function obsSourceGeometry(
  frame: { width: number; height: number },
  layer: ObsSourceLayer,
  framing: ObsSourceFraming = layer.obsSource.framing ??
    defaultObsSourceFraming,
) {
  const crop = layer.obsSource.crop;
  const width = frame.width - crop.left - crop.right;
  const height = frame.height - crop.top - crop.bottom;
  if (width <= 0 || height <= 0) return undefined;
  const fit = layer.fit ?? "fill";
  const horizontalScale = layer.width / width;
  const verticalScale = layer.height / height;
  const scales = {
    contain: {
      x: Math.min(horizontalScale, verticalScale),
      y: Math.min(horizontalScale, verticalScale),
    },
    cover: {
      x: Math.max(horizontalScale, verticalScale),
      y: Math.max(horizontalScale, verticalScale),
    },
    fill: { x: horizontalScale, y: verticalScale },
  } satisfies Record<
    NonNullable<ObsSourceLayer["fit"]>,
    { x: number; y: number }
  >;
  const scaleX = scales[fit].x * framing.zoom;
  const scaleY = scales[fit].y * framing.zoom;
  const imageWidth = width * scaleX;
  const imageHeight = height * scaleY;
  return {
    width,
    height,
    scaleX,
    scaleY,
    imageWidth,
    imageHeight,
    x: ((layer.width - imageWidth) * framing.horizontal) / 100,
    y: ((layer.height - imageHeight) * framing.vertical) / 100,
  };
}

/** Resolve framing to native source pixels. Inward pixel snapping keeps the source inside its layer. */
export function obsSourceFraming(
  frame: { width: number; height: number },
  layer: ObsSourceLayer,
) {
  const geometry = obsSourceGeometry(frame, layer);
  if (!geometry) return undefined;
  const { width, height, scaleX, scaleY, x, y } = geometry;
  const crop = layer.obsSource.crop;
  // Avoid a floating point epsilon cropping an extra whole source pixel.
  const left = Math.max(0, Math.ceil(-x / scaleX - 1e-9));
  const top = Math.max(0, Math.ceil(-y / scaleY - 1e-9));
  const right = Math.max(
    0,
    Math.ceil((x + width * scaleX - layer.width) / scaleX - 1e-9),
  );
  const bottom = Math.max(
    0,
    Math.ceil((y + height * scaleY - layer.height) / scaleY - 1e-9),
  );
  if (width <= left + right || height <= top + bottom) return undefined;
  return {
    crop: {
      left: crop.left + left,
      top: crop.top + top,
      right: crop.right + right,
      bottom: crop.bottom + bottom,
    },
    x: x + left * scaleX,
    y: y + top * scaleY,
    width: (width - left - right) * scaleX,
    height: (height - top - bottom) * scaleY,
    scaleX,
    scaleY,
  };
}
