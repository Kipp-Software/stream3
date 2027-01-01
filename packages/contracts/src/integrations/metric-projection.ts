import type { MetricsSnapshot } from "./metrics";
import type { Overlay, OverlayLayer } from "../editor/overlay";
import { compiledReferences } from "../automation/variables";
import { layerVisible } from "../editor/groups";

const layerReferences = new WeakMap<OverlayLayer, Set<string>>();
function references(layer: OverlayLayer) {
  let refs = layerReferences.get(layer);
  if (refs) return refs;
  refs = new Set(
    [...layer.text.matchAll(/\{\{\s*([a-z][a-z0-9_.]*)\s*\}\}/g)].map(
      (match) => match[1],
    ),
  );
  if (layer.binding) {
    try {
      for (const ref of compiledReferences(layer.binding.expression))
        refs.add(ref);
    } catch {
      /* An unfinished editor expression has no valid dependencies yet. */
    }
  }
  layerReferences.set(layer, refs);
  return refs;
}
/** Published clients receive values they render, never source configuration or unrelated readings. */
export function metricProjection() {
  let previous: MetricsSnapshot | undefined;
  let signature = "";
  let lastLayers: readonly OverlayLayer[] | undefined,
    lastSnapshot: MetricsSnapshot | undefined;
  return (
    layers: readonly OverlayLayer[],
    snapshot?: MetricsSnapshot,
  ): MetricsSnapshot | undefined => {
    if (!snapshot) return undefined;
    if (lastLayers === layers && lastSnapshot === snapshot) return previous;
    lastLayers = layers;
    lastSnapshot = snapshot;
    const metrics: MetricsSnapshot["metrics"] = {};
    const variables: MetricsSnapshot["variables"] = {};
    for (const layer of layers)
      for (const ref of references(layer)) {
        if (ref.includes(".")) {
          if (snapshot.metrics[ref]) metrics[ref] = snapshot.metrics[ref];
        } else if (snapshot.variables[ref])
          variables[ref] = snapshot.variables[ref];
      }
    const value = { sources: [], definitions: [], metrics, variables };
    const next = JSON.stringify(value);
    if (next !== signature) {
      signature = next;
      previous = value;
    }
    return previous;
  };
}
export function overlayMetricProjection() {
  const project = metricProjection();
  let overlay: Overlay | null | undefined;
  let layers: OverlayLayer[] = [];
  return (next: Overlay | null, snapshot: MetricsSnapshot) => {
    if (next !== overlay) {
      overlay = next;
      layers = next?.layers.filter((layer) => layerVisible(next, layer)) ?? [];
    }
    return project(layers, snapshot)!;
  };
}
