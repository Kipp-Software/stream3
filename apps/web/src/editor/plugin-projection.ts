import type { Overlay, OverlayLayer, PluginData } from "@stream3/contracts";

/** One editor owns this memo. Geometry edits reuse plugin identity; weak keys
 * avoid retaining replaced package snapshots or undo history. */
export function createPluginMatcher() {
  type Plugin = NonNullable<OverlayLayer["plugin"]>;
  const serialized = new WeakMap<Plugin, string>();
  const identity = (plugin: Plugin) => {
    let value = serialized.get(plugin);
    if (value === undefined) {
      // Property edits only change presentation. All code, bindings and grants
      // must still match before the editor reuses a saved layer's source data.
      value = JSON.stringify({
        ...plugin,
        manifest: {
          ...plugin.manifest,
          components: plugin.manifest.components.map(
            ({ values: _values, ...component }) => component,
          ),
        },
      });

      serialized.set(plugin, value);
    }
    return value;
  };
  return (layer: OverlayLayer, source: OverlayLayer | undefined) =>
    layer.kind === "plugin" &&
    source?.kind === "plugin" &&
    layer.id === source.id &&
    (layer.plugin === source.plugin ||
      identity(layer.plugin) === identity(source.plugin));
}

export function createEditorPluginProjection() {
  const matches = createPluginMatcher();
  let previous:
    | {
        current: Overlay;
        saved: Overlay;
        data: Record<string, PluginData>;
        result: Record<string, PluginData>;
      }
    | undefined;
  return (
    current: Overlay | undefined,
    saved: Overlay | undefined,
    data: Record<string, PluginData> | undefined,
  ): Record<string, PluginData> | undefined => {
    if (!current || !saved || !data || current.id !== saved.id)
      return undefined;
    if (current === saved) return data;
    if (
      previous?.current === current &&
      previous.saved === saved &&
      previous.data === data
    )
      return previous.result;
    const savedLayers = new Map(saved.layers.map((layer) => [layer.id, layer]));
    const result: Record<string, PluginData> = {};
    for (const layer of current.layers) {
      const source = savedLayers.get(layer.id);
      if (Object.hasOwn(data, layer.id) && matches(layer, source))
        result[layer.id] = data[layer.id];
    }
    previous = { current, saved, data, result };
    return result;
  };
}
