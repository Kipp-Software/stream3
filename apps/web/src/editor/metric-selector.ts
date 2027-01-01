import type { ConnectionState } from "@stream3/client";
import {
  metricProjection,
  type OverlayLayer,
  type MetricsSnapshot,
} from "@stream3/contracts";

/** One editor consumer retains a snapshot until its rendered values or catalog change.
 * Recreating the selector for new layers reads the latest complete snapshot. */
export function editorMetricSelector(
  layers: readonly OverlayLayer[],
  inspector = false,
) {
  const project = metricProjection();
  const usesSources = layers.some(
    (layer) => layer.kind === "alert" || layer.kind === "chat",
  );
  // Threshold inputs own a local, potentially unfinished expression. Their complete
  // readings must remain live until that expression is committed to the layer.
  const localExpression =
    inspector && layers.some((layer) => layer.alert?.event === "threshold");
  let previous: MetricsSnapshot | undefined;
  let values: MetricsSnapshot | undefined;
  let catalog = "";
  return (state: ConnectionState) => {
    const snapshot = state.data?.metrics;
    if (localExpression) return snapshot;
    if (!snapshot) {
      previous = undefined;
      values = undefined;
      catalog = "";
      return undefined;
    }
    const nextValues = project(layers, snapshot);
    const nextCatalog = JSON.stringify({
      definitions: inspector ? snapshot.definitions : undefined,
      metrics: inspector
        ? Object.values(snapshot.metrics).map(({ key, type }) => [key, type])
        : undefined,
      sources: usesSources
        ? snapshot.sources.map(
            ({
              status: _status,
              error: _error,
              updatedAt: _updatedAt,
              ...source
            }) => source,
          )
        : undefined,
    });
    if (!previous || nextValues !== values || nextCatalog !== catalog) {
      previous = snapshot;
      values = nextValues;
      catalog = nextCatalog;
    }
    return previous;
  };
}
