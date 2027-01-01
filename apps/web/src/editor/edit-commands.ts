import * as Schema from "effect/Schema";
import {
  LayerSchema,
  validateDecodedLayer,
  layerLocked,
  layerLimits,
  type LayerEdit,
  type LayerKind,
  type OverlayLayer,
  type LayerPatch,
  type Overlay,
} from "@stream3/contracts";

type EditResult =
  | { type: "accepted"; overlay: Overlay }
  | { type: "rejected"; reason: string };
const decodeLayer = Schema.decodeUnknownSync(LayerSchema);
const geometryKeys = ["x", "y", "width", "height"] as const;

// Capture both identity and kind before an asynchronous inspector action can outlive its target.
export function layerEdit<K extends LayerKind>(
  layer: { id: string; kind: K },
  patch: LayerPatch<NoInfer<K>>,
): LayerEdit {
  // TypeScript cannot distribute the concrete generic through the mapped union.
  return { id: layer.id, kind: layer.kind, patch } as LayerEdit;
}

export type CanvasMenuTarget =
  | {
      type: "canvas";
      point: { x: number; y: number };
      anchor: { clientX: number; clientY: number };
    }
  | { type: "item"; id: string; anchor: { clientX: number; clientY: number } };

export function menuTarget(
  id: string,
  anchor: { clientX: number; clientY: number },
  bounds: { left: number; top: number },
  scale: number,
): CanvasMenuTarget {
  return id
    ? { type: "item", id, anchor }
    : {
        type: "canvas",
        anchor,
        point: {
          x: (anchor.clientX - bounds.left) / scale,
          y: (anchor.clientY - bounds.top) / scale,
        },
      };
}

export function insertLayer(
  overlay: Overlay,
  layer: OverlayLayer,
  point?: { x: number; y: number },
) {
  if (
    overlay.layers.length >= layerLimits.count ||
    overlay.layers.some((item) => item.id === layer.id) ||
    overlay.groups?.some((item) => item.id === layer.id)
  )
    return null;
  const inserted = point
    ? {
        ...layer,
        x: Math.max(
          0,
          Math.min(overlay.width - layer.width, Math.round(point.x)),
        ),
        y: Math.max(
          0,
          Math.min(overlay.height - layer.height, Math.round(point.y)),
        ),
      }
    : layer;
  return {
    overlay: { ...overlay, layers: [...overlay.layers, inserted] },
    selected: layer.id,
    inspector: "properties" as const,
  };
}

/** Inspector and CSS input share one boundary for payload compatibility and locks. */
export function patchEditorLayer(
  overlay: Overlay,
  { id, kind, patch }: LayerEdit,
): EditResult {
  const target = overlay.layers.find((layer) => layer.id === id);
  if (!target || target.kind !== kind)
    return { type: "rejected", reason: "Layer no longer exists" };
  if (
    layerLocked(overlay, target) &&
    geometryKeys.some(
      (key) => patch[key] !== undefined && patch[key] !== target[key],
    )
  )
    return {
      type: "rejected",
      reason: "Unlock the layer and its group before changing geometry",
    };
  if (
    Object.keys(patch).every((key) =>
      Object.is(
        patch[key as keyof LayerPatch],
        target[key as keyof LayerPatch],
      ),
    )
  )
    return { type: "accepted", overlay };
  let next: OverlayLayer;
  try {
    next = decodeLayer({
      ...target,
      ...patch,
      id: target.id,
      kind: target.kind,
    });
  } catch {
    return {
      type: "rejected",
      reason: "These properties do not match the layer type",
    };
  }
  try {
    validateDecodedLayer(next);
  } catch (error) {
    return {
      type: "rejected",
      reason: error instanceof Error ? error.message : "Invalid layer settings",
    };
  }
  return {
    type: "accepted",
    overlay: {
      ...overlay,
      layers: overlay.layers.map((layer) => (layer.id === id ? next : layer)),
    },
  };
}

export function setEditorItemFlag(
  overlay: Overlay,
  ids: readonly string[],
  key: "visible" | "locked",
  value: boolean,
): Overlay {
  let changed = false;
  const update = <T extends { id: string; visible: boolean; locked?: boolean }>(
    item: T,
  ): T => {
    if (!ids.includes(item.id) || item[key] === value) return item;
    changed = true;
    return { ...item, [key]: value };
  };
  const layers = overlay.layers.map(update);
  const groups = overlay.groups?.map(update);
  return changed
    ? { ...overlay, layers, ...(groups ? { groups } : {}) }
    : overlay;
}
