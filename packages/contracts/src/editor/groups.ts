import type { Overlay, OverlayLayer } from "../index";

export type LayerBox = { x: number; y: number; width: number; height: number };

export function layerVisible(overlay: Overlay, layer: OverlayLayer): boolean {
  return (
    layer.visible &&
    (overlay.groups?.find((g) => g.id === layer.groupId)?.visible ?? true)
  );
}

export function layerLocked(overlay: Overlay, layer: OverlayLayer): boolean {
  return (
    !!layer.locked ||
    !!overlay.groups?.find((g) => g.id === layer.groupId)?.locked
  );
}

/** Expand selected groups without changing the document's back-to-front order. */
export function selectionLayers(
  overlay: Overlay,
  ids: readonly string[],
): OverlayLayer[] {
  const selected = new Set(ids);
  return overlay.layers.filter(
    (l) => selected.has(l.id) || (l.groupId && selected.has(l.groupId)),
  );
}

export function selectionBounds(layers: readonly LayerBox[]): LayerBox | null {
  if (!layers.length) return null;
  const x = Math.min(...layers.map((l) => l.x));
  const y = Math.min(...layers.map((l) => l.y));
  return {
    x,
    y,
    width: Math.max(...layers.map((l) => l.x + l.width)) - x,
    height: Math.max(...layers.map((l) => l.y + l.height)) - y,
  };
}

/** Stack units are either a group or an ungrouped layer. Group members stay contiguous. */
export function stackItems(overlay: Overlay, groupId?: string): string[] {
  if (groupId)
    return overlay.layers.filter((l) => l.groupId === groupId).map((l) => l.id);
  return [...new Set(overlay.layers.map((l) => l.groupId ?? l.id))];
}
