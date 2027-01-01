import type { Stream3Client } from "@stream3/client";
import { useObsSourcePreviews, ObsSourcePreview } from "./ObsSourcePreview";
import {
  useMemo,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
} from "react";
import {
  overlayChatWindows,
  overlayEmoteProviders,
  layerLocked,
} from "@stream3/contracts";
import { useHostSelector, type useHostState } from "../state/useHostState";

import { SourceFramingFeed } from "./SourceFraming";
import type { SourceFraming, SourceSize } from "./obs-source-preview";
import { CanvasViewport } from "./CanvasViewport";
import { useChatFeed } from "../rendering/chat-feed";
import { editorMetricSelector } from "./metric-selector";
import { useChatPreview } from "./useChatPreview";

/** Live chat updates stay within the canvas subtree, independent of draft editing. */
export function EditorCanvas({
  client,
  token,
  runtime,
  previewChatActive,
  pauseSourcePreviews = false,
  onSourceSizes,
  onSourceFraming,
  ...props
}: Omit<
  ComponentProps<typeof CanvasViewport>,
  | "metrics"
  | "chatMessages"
  | "chatConnected"
  | "chatPreviewMessages"
  | "chatPreviewConnected"
> & {
  onSourceSizes?: (sizes: Record<string, SourceSize>) => void;
  onSourceFraming?: (id: string, framing: SourceFraming) => void;
  client: Stream3Client;
  token: string;
  previewChatActive: boolean;
  pauseSourcePreviews?: boolean;
  runtime: ReturnType<typeof useHostState>["runtime"];
}) {
  const [framingId, setFramingId] = useState<string>();
  const obsConnected = useHostSelector(
    runtime,
    (state) => state.data?.obs.connected ?? false,
  );
  const sourcePreviews = useObsSourcePreviews(
    client,
    props.overlay,
    Boolean(props.editing && obsConnected && !pauseSourcePreviews),
  );
  const dimensions = useRef("");
  useEffect(() => {
    if (pauseSourcePreviews) return;
    const sizes = Object.fromEntries(
      Object.entries(sourcePreviews.frames).flatMap(([id, preview]) =>
        preview.status === "ready"
          ? [[id, { width: preview.frame.width, height: preview.frame.height }]]
          : [],
      ),
    );
    const key = JSON.stringify(sizes);
    if (dimensions.current !== key) {
      dimensions.current = key;
      onSourceSizes?.(sizes);
    }
  }, [sourcePreviews.frames, onSourceSizes, pauseSourcePreviews]);
  const selectMetrics = useMemo(
    () => editorMetricSelector(props.overlay.layers),
    [props.overlay.layers],
  );
  const metrics = useHostSelector(runtime, selectMetrics);
  const availableSources = new Set(
    metrics?.sources
      .filter((source) => source.enabled && source.kind === "custom")
      .map((source) => source.id),
  );
  const windows = overlayChatWindows(props.overlay)
    .map((window) => ({
      ...window,
      externalSources: window.externalSources?.filter((id) =>
        availableSources.has(id),
      ),
    }))
    .filter(
      (window) => window.platforms.length || window.externalSources?.length,
    );
  const chat = useChatFeed(
    props.assetOrigin ?? "",
    token,
    undefined,
    overlayEmoteProviders(props.overlay),
    windows,
  );
  const preview = useChatPreview(previewChatActive, props.replay ?? 0);
  const messages = useMemo(
    () =>
      previewChatActive
        ? [
            ...chat.messages.filter((message) => message.platform !== "twitch"),
            ...preview.messages,
          ].sort((a, b) => a.timestamp - b.timestamp)
        : undefined,
    [previewChatActive, chat.messages, preview.messages],
  );
  return (
    <CanvasViewport
      key={props.overlay.id}
      {...props}
      onFrameSource={setFramingId}
      framingSourceId={framingId}
      renderObsSource={(layer) => {
        if (layer.kind !== "obs-source") return null;
        const preview = sourcePreviews.frames[layer.obsSource.inputUuid];
        return (
          <SourceFramingFeed
            layer={layer}
            active={framingId === layer.id}
            onActiveChange={(active) =>
              setFramingId(active ? layer.id : undefined)
            }
            frame={preview?.status === "ready" ? preview.frame : undefined}
            selected={(props.selection ?? [props.selected]).includes(layer.id)}
            disabled={!props.editing || layerLocked(props.overlay, layer)}
            change={(framing) => onSourceFraming?.(layer.id, framing)}
            begin={props.onGestureStart}
            end={props.onGestureEnd}
          >
            <ObsSourcePreview
              layer={layer}
              preview={preview}
              eligible={sourcePreviews.ids.includes(layer.obsSource.inputUuid)}
              connected={obsConnected}
            />
          </SourceFramingFeed>
        );
      }}
      metrics={metrics}
      chatMessages={chat.messages}
      externalChat={chat.external}
      chatConnected={chat.connected}
      chatPreviewMessages={messages}
      chatPreviewConnected={preview.connected}
    />
  );
}
