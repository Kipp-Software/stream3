import { reloadRelease } from "../rendering/reload-release";
import * as stylex from "@stylexjs/stylex";
import {
  memo,
  useMemo,
  useSyncExternalStore,
  useRef,
  useEffect,
  useState,
} from "react";
import {
  budgetChatLayers,
  browserTestDurationMs,
  obsGraphicsOverlay,
  chatAnimationBudget,
  layerVisible,
  metricProjection,
  type Overlay,
  type OverlayLayer,
  type RendererObservation,
  rendererHealthLimits,
} from "@stream3/contracts";
import {
  Stream3Client,
  createBroadcastRuntime,
  livePeer,
  createComponentPlayer,
} from "@stream3/client";
import { LayerContent } from "../rendering/LayerContent";
import { ChatLayer, useChatFeed } from "../rendering/ChatLayer";
import { useDesignFonts } from "../rendering/useDesignFonts";
import { geometryStyles, layerStyles } from "../rendering/geometry.stylex";
type LiveSource = {
  observations: Map<string, RendererObservation>;
  runtime: Pick<
    ReturnType<typeof createBroadcastRuntime>,
    "getSnapshot" | "subscribe"
  >;
  token: string;
  overlayId: string;
};
const LiveLayerContent = memo(function LiveLayerContent({
  layer,
  overlayId,
  live,
  animationBudget,
}: {
  layer: OverlayLayer;
  overlayId: string;
  live: LiveSource;
  animationBudget: number;
}) {
  const [project] = useState(metricProjection);
  const layers = useMemo(() => [layer], [layer]);
  const metrics = useSyncExternalStore(live.runtime.subscribe, () =>
    project(layers, live.runtime.getSnapshot().data?.metrics),
  );
  const playback = useSyncExternalStore(live.runtime.subscribe, () =>
    layer.kind === "alert"
      ? live.runtime.getSnapshot().data?.alertPlayback
      : undefined,
  );
  const widget = useSyncExternalStore(
    live.runtime.subscribe,
    () => live.runtime.getSnapshot().data?.widgets?.[layer.id],
  );
  const pluginData = useSyncExternalStore(live.runtime.subscribe, () =>
    layer.kind === "plugin"
      ? live.runtime.getSnapshot().data?.pluginData?.[layer.id]
      : undefined,
  );
  const player =
    layer.kind === "plugin" &&
    layer.plugin.manifest.components.some(
      (c) => c.id === layer.plugin.componentId && c.playback,
    );
  const version = useSyncExternalStore(live.runtime.subscribe, () =>
    player ? live.runtime.getSnapshot().data?.version : undefined,
  );
  const revision = useSyncExternalStore(live.runtime.subscribe, () =>
    player ? live.runtime.getSnapshot().data?.revision : undefined,
  );
  const bindPlayer = useMemo(
    () =>
      version !== undefined && revision !== undefined
        ? (update: Parameters<typeof createComponentPlayer>[2]) =>
            createComponentPlayer(
              { overlayId, layerId: layer.id, version, revision },
              live.token,
              update,
            )
        : undefined,
    [overlayId, layer.id, version, revision, live.token],
  );
  const observe = useMemo(
    () => (value: RendererObservation) => {
      if (live.observations.has(layer.id) || live.observations.size < 256)
        live.observations.set(layer.id, value);
    },
    [live, layer.id],
  );
  return (
    <LayerContent
      key={player ? `${revision}-${version}` : layer.id}
      pluginData={pluginData}
      bindPlayer={bindPlayer}
      widget={widget}
      l={layer}
      overlayId={overlayId}
      metrics={metrics}
      mode="broadcast"
      playback={playback}
      report={observe}
      chatContent={
        layer.kind === "chat" ? (
          <LiveChatLayer
            layer={layer}
            live={live}
            animationBudget={animationBudget}
          />
        ) : undefined
      }
    />
  );
});
function LiveChatLayer({
  layer,
  live,
  animationBudget,
}: {
  layer: OverlayLayer;
  live: LiveSource;
  animationBudget: number;
}) {
  const chat = useChatFeed("", live.token, live.overlayId);
  return (
    <ChatLayer
      animationBudget={animationBudget}
      layer={layer}
      messages={chat.messages}
      external={chat.external}
      connected={chat.connected}
    />
  );
}

export function BroadcastOverlay() {
  const [query] = useState(() => new URLSearchParams(location.search));
  const band = query.get("obs-band");
  const overlayId = query.get("overlay");
  const browser = query.get("browser") === "1" && band === null;
  const tokenKey = `stream3-overlay-token:${overlayId ?? ""}`;
  const [token] = useState(
    () => location.hash.slice(1) || sessionStorage.getItem(tokenKey) || "",
  );
  const [runtime] = useState(() =>
    createBroadcastRuntime(
      new Stream3Client({
        url: location.origin,
        token: token,
        name: "Broadcast",
      }),
      overlayId ?? "",
      browser ? "browser" : "managed",
    ),
  );
  const status = useSyncExternalStore(
    runtime.subscribe,
    () => runtime.getSnapshot().status,
  );
  useEffect(() => {
    if (status === "incompatible") reloadRelease();
  }, [status]);
  const overlay = useSyncExternalStore(
    runtime.subscribe,
    () => runtime.getSnapshot().data?.overlay,
  );
  const live = useMemo(
    () => ({
      runtime,
      observations: new Map<string, RendererObservation>(),
      token: token,
      overlayId: overlayId ?? "",
    }),
    [runtime, token, overlayId],
  );
  useEffect(() => {
    const abort = new AbortController();
    let busy = false;
    const report = async () => {
      if (busy) return;
      const snapshot = runtime.getSnapshot().data;
      const ids = new Set(
        snapshot?.overlay
          ? obsGraphicsOverlay(snapshot.overlay, band).layers.map(
              (layer) => layer.id,
            )
          : [],
      );
      const active = snapshot?.alertPlayback?.active.filter((item) =>
        ids.has(item.layer.id),
      );
      if (!active) return;
      for (const key of live.observations.keys())
        if (!active.some((item) => item.layer.id === key))
          live.observations.delete(key);
      busy = true;
      try {
        await livePeer(location.origin, live.token).health(
          {
            overlayId: live.overlayId,
            observations: active.slice(0, 256).map((item) => {
              const value = live.observations.get(item.layer.id);
              return value?.id === item.id && value.startedAt === item.startedAt
                ? value
                : {
                    id: item.id,
                    startedAt: item.startedAt,
                    status: "loading" as const,
                  };
            }),
          },
          abort.signal,
        );
      } catch {
        /* Health loss never interrupts rendering or replays delivery. */
      } finally {
        busy = false;
      }
    };
    const timer = setInterval(
      () => void report(),
      rendererHealthLimits.intervalMs,
    );
    return () => {
      clearInterval(timer);
      abort.abort();
      live.observations.clear();
    };
  }, [live, runtime, band]);
  useEffect(() => {
    if (token) sessionStorage.setItem(tokenKey, token);
    // OBS cache refresh can clear sessionStorage. Keep the credential in the
    // URL fragment so reloading the Browser Source can authenticate again.
    // Fragments are never sent as part of HTTP requests.
    const reconnect = () => runtime.reconnect();
    window.addEventListener("online", reconnect);
    return () => window.removeEventListener("online", reconnect);
  }, [runtime, token, tokenKey]);
  const graphics = useMemo(
    () =>
      overlay
        ? obsGraphicsOverlay(
            { ...overlay, layers: budgetChatLayers(overlay) },
            band,
          )
        : undefined,
    [overlay, band],
  );
  return graphics ? (
    <BroadcastCanvas
      overlay={graphics}
      live={live}
      browser={browser}
      chatBudget={Math.floor(
        chatAnimationBudget /
          Math.max(
            1,
            overlay!.layers.filter(
              (layer) => layer.kind === "chat" && layerVisible(overlay!, layer),
            ).length,
          ),
      )}
    />
  ) : null;
}

function BrowserTest({ live }: { live: LiveSource }) {
  const test = useSyncExternalStore(
    live.runtime.subscribe,
    () => live.runtime.getSnapshot().data?.browserTest,
  );
  return test ? <TestAlert key={test.id} startedAt={test.startedAt} /> : null;
}

// A dropped connection must never leave a test graphic on the program.
function TestAlert({ startedAt }: { startedAt: number }) {
  const expires = startedAt + browserTestDurationMs;
  const [visible, setVisible] = useState(() => expires > Date.now());
  useEffect(() => {
    const timer = setTimeout(
      () => setVisible(false),
      Math.min(browserTestDurationMs, Math.max(0, expires - Date.now())),
    );
    return () => clearTimeout(timer);
  }, [expires]);
  if (!visible) return null;
  return (
    <div {...stylex.props(styles.test)}>
      <strong {...stylex.props(styles.testLabel)}>stream3 · Test alert</strong>
      Browser source connected
    </div>
  );
}

export function BroadcastCanvas({
  overlay,
  live,
  browser = false,
  chatBudget,
}: {
  overlay: Overlay;
  live: LiveSource;
  browser?: boolean;
  chatBudget?: number;
}) {
  useDesignFonts(overlay, "");
  const layers = useMemo(
    () =>
      budgetChatLayers(overlay).filter((layer) => layerVisible(overlay, layer)),
    [overlay],
  );
  const budget = Math.floor(
    chatAnimationBudget /
      Math.max(1, layers.filter((layer) => layer.kind === "chat").length),
  );
  const viewport = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const observer = new ResizeObserver(() =>
      setScale(element.clientWidth / 1920),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={viewport} {...stylex.props(styles.viewport)}>
      <div
        {...stylex.props(
          styles.surface,
          styles.scale(scale),
          styles.background(overlay.background),
        )}
      >
        {layers.map((layer) => (
          <div
            key={layer.id}
            data-layer-id={layer.id}
            {...stylex.props(
              geometryStyles.layer,
              layerStyles[layer.kind],
              geometryStyles.box(layer.x, layer.y, layer.width, layer.height),
              geometryStyles.passive,
            )}
          >
            <LiveLayerContent
              layer={layer}
              overlayId={overlay.id}
              live={live}
              animationBudget={chatBudget ?? budget}
            />
          </div>
        ))}
        {browser && <BrowserTest live={live} />}
      </div>
    </div>
  );
}
const styles = stylex.create({
  test: {
    position: "absolute",
    top: 96,
    left: "50%",
    transform: "translateX(-50%)",
    paddingBlock: 24,
    paddingInline: 40,
    borderRadius: 20,
    backgroundColor: "#151a17",
    color: "#fff",
    textAlign: "center",
    fontFamily: "system-ui, sans-serif",
    fontSize: 38,
    fontWeight: 600,
    lineHeight: 1.3,
    pointerEvents: "none",
  },
  testLabel: {
    display: "block",
    color: "#bfea69",
    fontSize: 26,
    marginBottom: 6,
  },
  viewport: {
    position: "relative",
    overflow: "hidden",
    backgroundColor: "transparent",
    width: "100vw",
    height: "100vh",
  },
  surface: {
    position: "absolute",
    left: 0,
    top: 0,
    width: 1920,
    height: 1080,
    transformOrigin: "top left",
    overflow: "hidden",
  },
  scale: (scale: number) => ({ transform: `scale(${scale})` }),
  background: (backgroundColor: string) => ({ backgroundColor }),
});
