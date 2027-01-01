import {
  automationEventChoices,
  type MetricsSnapshot,
  type Overlay,
  type ApiOutput,
} from "@stream3/contracts";
/** Resource choices use confirmed publications and the live provider/OBS state. */
export function automationCatalog(
  metrics: MetricsSnapshot,
  publications: readonly Overlay[],
  obs: ApiOutput<"/api/automations/catalog">["obs"],
): ApiOutput<"/api/automations/catalog"> {
  return {
    events: automationEventChoices(metrics),
    alerts: publications.flatMap((overlay) =>
      overlay.layers
        .filter((layer) => layer.kind === "alert")
        .map((layer) => ({
          overlayId: overlay.id,
          overlayName: overlay.name,
          layerId: layer.id,
          layerName: layer.name,
          settings: layer.alert,
        })),
    ),
    obs,
  };
}
