import type { ConnectionState } from "@stream3/client";
import type { OverlayLayer } from "@stream3/contracts";
import { useMemo, type ComponentProps } from "react";
import { LayerProperties as Properties } from "./LayerProperties";
import { useHostSelector, type useHostState } from "../state/useHostState";
import { editorMetricSelector } from "./metric-selector";

const selectObs = (state: ConnectionState) => state.data?.obs;
const equalSources = (
  a: ReturnType<typeof selectObs>,
  b: ReturnType<typeof selectObs>,
) =>
  a?.connected === b?.connected &&
  (a?.sources?.length ?? 0) === (b?.sources?.length ?? 0) &&
  (a?.sources ?? []).every(
    (source, index) =>
      source.inputUuid === b?.sources?.[index]?.inputUuid &&
      source.inputName === b?.sources?.[index]?.inputName,
  );

type Runtime = ReturnType<typeof useHostState>["runtime"];

/** Subscribe to the readings used by the inspector and both comparison panes. */
export function useLayerPropertyData(
  runtime: Runtime,
  layer: OverlayLayer,
  original?: OverlayLayer,
) {
  const selectMetrics = useMemo(
    () =>
      editorMetricSelector(
        original && original !== layer ? [original, layer] : [layer],
        true,
      ),
    [layer, original],
  );
  const metrics = useHostSelector(runtime, selectMetrics);
  const obs = useHostSelector(runtime, selectObs, equalSources);
  return { metrics, obs };
}

export function LayerProperties({
  runtime,
  ...props
}: Omit<
  Extract<ComponentProps<typeof Properties>, { dirty: boolean }>,
  "metrics" | "obs"
> & {
  runtime: Runtime;
}) {
  const data = useLayerPropertyData(runtime, props.layer);
  return <Properties {...props} {...data} />;
}
