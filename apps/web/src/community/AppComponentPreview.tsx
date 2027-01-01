import { useLayoutEffect, useMemo, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import type { PluginManifest, PluginJson } from "@stream3/contracts";
import { createPluginLayer } from "../editor/layer-catalog";
import { PluginComponent } from "../rendering/PluginComponent";
import { Text } from "../ui/Text";
import { colors, space } from "../ui/tokens.stylex";

export function AppComponentPreview({
  manifest,
  componentId,
  sample,
  origin,
}: {
  manifest: PluginManifest;
  componentId: string;
  sample?: PluginJson;
  origin: string;
}) {
  // Use the same snapshot, property defaults and dimensions as a new draft layer.
  const layer = useMemo(
    () => createPluginLayer(manifest, componentId, "preview"),
    [manifest, componentId],
  );
  const { width, height } = layer;
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      setScale(
        Math.min(
          1,
          entry.contentRect.width / width,
          entry.contentRect.height / height,
        ),
      );
    });
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, [width, height]);
  const data = useMemo(
    () => ({ status: "ready" as const, data: sample ?? {} }),
    [sample],
  );
  return (
    <>
      <Text size="small" tone="muted">
        {width} × {height} ·{" "}
        {sample === undefined ? "Default appearance" : "Sample data"} · No live
        sources connected
      </Text>
      <div ref={box} {...stylex.props(styles.stage(height))}>
        <div
          {...stylex.props(
            styles.content(width, height, layer.fontSize, scale),
          )}
        >
          <PluginComponent
            component={layer.plugin.manifest.components[0]}
            data={data}
            origin={origin}
            editing
          />
        </div>
      </div>
    </>
  );
}
const styles = stylex.create({
  stage: (height: number) => ({
    backgroundColor: colors["--input"],
    marginTop: space.md,
    position: "relative",
    overflow: "hidden",
    height,
    minHeight: 120,
    maxHeight: "60dvh",
  }),
  content: (
    width: number,
    height: number,
    fontSize: number,
    scale: number,
  ) => ({
    width,
    height,
    fontSize,
    position: "absolute",
    left: "50%",
    top: "50%",
    display: "grid",
    placeItems: "center",
    overflow: "hidden",
    overflowWrap: "anywhere",
    transform: `translate(-50%, -50%) scale(${scale})`,
  }),
});
