import * as stylex from "@stylexjs/stylex";
import type { Stream3Client } from "@stream3/client";
import {
  chatPlatforms,
  layerVisible,
  type ChatMessage,
  type MetricsSnapshot,
  type Overlay,
  type OverlayLayer,
  type PluginData,
} from "@stream3/contracts";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  draftAlertResults,
  type DraftAlertPlayback,
} from "../alerts/draft-alert";
import { geometryStyles, layerStyles } from "../rendering/geometry.stylex";
import { LayerContent } from "../rendering/LayerContent";
import { useDesignFonts } from "../rendering/useDesignFonts";
import { colors, shape, space, type } from "../ui/tokens.stylex";
import { backdropStyles } from "./canvas-backdrop.styles";
import { canvasView, type Backdrop } from "./canvas-view";
import { ObsSourcePreview, useObsSourcePreviews } from "./ObsSourcePreview";
import type { SourceSize } from "./obs-source-preview";
import { useChatPreview } from "./useChatPreview";
import { createPluginMatcher } from "./plugin-projection";

export const hasTwitch = (layer: OverlayLayer) =>
  layer.kind === "chat" &&
  (layer.chat?.platforms ?? chatPlatforms).includes("twitch");

// The paused preview shares one fictional conversation and one instant. Age,
// order and platform filters can change without losing the comparison.
const sampleTime = Date.now();
const messages: ChatMessage[] = (
  [
    ["twitch", "LunaPines", "#e1aeff", "We made it to the lake!", 29],
    ["kick", "Nocturne", "#a7e987", "This music is perfect", 20],
    ["youtube", "PixelFox", "#ffbb8d", "Wait, did you see that shortcut?", 15],
    ["twitch", "Clover", "#ffc0dd", "That last turn 😭", 11],
    ["kick", "MintRaven", "#82ebc3", "Another round?", 7],
    ["youtube", "Ember", "#ffbc8a", "GG everyone ✨", 3],
    ["twitch", "RiverSky", "#beb2ff", "That finish was so close!", 0],
  ] as const
).map(([platform, author, color, text, age]) => ({
  id: `sample-${author}`,
  authorId: author,
  channelId: "preview",
  platform,
  author,
  color,
  badges: author === "RiverSky" ? [{ label: "Subscriber" }] : [],
  fragments: [{ text }],
  timestamp: sampleTime - age * 1000,
  receivedAt: sampleTime - age * 1000,
}));

export function LayerPreviewCanvas({
  overlay,
  original,
  layer,
  compare,
  backdrop,
  metrics,
  client,
  obsConnected = false,
  onSourceSize,
  assetOrigin = "",
  pluginData,
  playing,
  replay,
  test,
}: {
  overlay: Overlay;
  original: OverlayLayer;
  layer: OverlayLayer;
  compare: boolean;
  backdrop: Backdrop;
  metrics?: MetricsSnapshot;
  client?: Stream3Client;
  obsConnected?: boolean;
  onSourceSize?: (size: SourceSize | undefined) => void;
  assetOrigin?: string;
  pluginData?: PluginData;
  playing: boolean;
  replay: number;
  test?: DraftAlertPlayback;
}) {
  const frame = useRef<HTMLElement>(null);
  const [matches] = useState(createPluginMatcher);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width, height });
    });
    observer.observe(frame.current!);
    return () => observer.disconnect();
  }, []);
  useDesignFonts(overlay, assetOrigin);
  const layers = compare ? [original, layer] : [layer];
  const connected = !!client && obsConnected;
  const source = useObsSourcePreviews(client, overlay, connected, layers);
  const preview =
    layer.kind === "obs-source"
      ? source.frames[layer.obsSource.inputUuid]
      : undefined;
  const dimensions = preview?.status === "ready" ? preview.frame : undefined;
  const width = dimensions?.width;
  const height = dimensions?.height;
  useEffect(() => {
    onSourceSize?.(width && height ? { width, height } : undefined);
  }, [width, height, onSourceSize]);

  const chat = useChatPreview(
    playing && layers.some((l) => hasTwitch(l) && layerVisible(overlay, l)),
    replay,
  );
  const sample = playing && test?.draft === overlay ? test.event : undefined;
  // Keep both views at a common scale even while dimensions are edited.
  const target = compare
    ? {
        width: Math.max(original.width, layer.width),
        height: Math.max(original.height, layer.height),
      }
    : layer;
  const { scale } = canvasView(size, target, null, "scene");
  return (
    <div {...stylex.props(styles.container)}>
      {layers.map((item, index) => {
        const before = compare && !index;
        const label = before ? "Before" : compare ? "After" : "Focus";
        const simulate = chat.connected && hasTwitch(item);
        const status = !layerVisible(overlay, item)
          ? item.visible
            ? "Hidden by group"
            : "Layer hidden"
          : sample &&
              !draftAlertResults(
                { ...overlay, layers: [item] },
                sample,
              ).playback.layerIds.has(item.id)
            ? "This alert does not match the sample"
            : null;
        return (
          <section
            key={before ? "before" : "current"}
            ref={before ? undefined : frame}
            aria-label={compare ? label : "Layer preview"}
            data-layer-preview={label.toLowerCase()}
            {...stylex.props(styles.pane, backdropStyles[backdrop])}
          >
            {status ? (
              <span {...stylex.props(styles.label)}>{status}</span>
            ) : (
              <div
                {...stylex.props(
                  geometryStyles.layer,
                  geometryStyles.passive,
                  layerStyles[item.kind],
                  styles.box(item.width, item.height, scale),
                )}
              >
                <LayerContent
                  l={item}
                  overlayId={overlay.id}
                  mode="studio"
                  canEdit={false}
                  playing={playing}
                  replay={replay}
                  metrics={metrics}
                  pluginData={matches(item, original) ? pluginData : undefined}
                  previewEvent={sample}
                  assetOrigin={assetOrigin}
                  chatMessages={simulate ? chat.messages : messages}
                  chatSampleTime={simulate ? undefined : sampleTime}
                  obsSourceContent={
                    item.kind === "obs-source" && (
                      <ObsSourcePreview
                        layer={item}
                        connected={connected}
                        preview={source.frames[item.obsSource.inputUuid]}
                      />
                    )
                  }
                />
              </div>
            )}
            <span {...stylex.props(styles.label, styles.info)}>
              {compare && <strong>{label}</strong>}
              {item.width} × {item.height} px
            </span>
          </section>
        );
      })}
    </div>
  );
}

const styles = stylex.create({
  container: {
    flex: 1,
    minWidth: 0,
    minHeight: 0,
    display: "flex",
    gap: 1,
    backgroundColor: colors["--line"],
    flexDirection: { default: "row", "@media (max-width: 880px)": "column" },
  },
  pane: {
    isolation: "isolate",
    overflow: "hidden",
    position: "relative",
    flex: 1,
    minWidth: 0,
    minHeight: 0,
    display: "grid",
    placeItems: "center",
    backgroundColor: colors["--input"],
  },
  box: (width: number, height: number, scale: number) => ({
    width,
    height,
    left: "50%",
    top: "50%",
    transform: `translate(-50%, calc(-50% + 8px)) scale(${scale})`,
  }),
  label: {
    color: colors["--text"],
    backgroundColor: colors["--panel"],
    borderRadius: shape.control,
    fontSize: type.label,
    paddingBlock: space.xs,
    paddingInline: space.md,
  },
  info: {
    display: "flex",
    alignItems: "center",
    gap: space.md,
    position: "absolute",
    top: space.md,
    left: space.md,
    fontVariantNumeric: "tabular-nums",
  },
});
