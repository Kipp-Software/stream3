import * as stylex from "@stylexjs/stylex";
import { canvasGuide, type } from "../ui/tokens.stylex";
import { MediaStatus } from "../ui/MediaStatus";
import {
  assetUrl,
  resolveGoal,
  type OverlayLayer,
  type WidgetValue,
  type Activity,
  type MetricsSnapshot,
  type AlertPlayback,
  type RendererObservation,
  type ChatMessage,
  type ExternalChatRow,
  type PluginData,
} from "@stream3/contracts";
import {
  memo,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { animationSpec, animationKey } from "./animation";
import { designFontFamily } from "./useDesignFonts";
import { OverlayWidget } from "./OverlayWidget";
import { AlertPlayer } from "./AlertPlayer";
import { ChatLayer } from "./ChatLayer";
import { PluginComponent, type BindPlayer } from "./PluginComponent";
function AnimatedContent({
  layer,
  active,
  replay,
  eventId,
  children,
}: {
  layer: OverlayLayer;
  active: boolean;
  replay: number;
  eventId?: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const key = animationKey(layer);
  const play = useEffectEvent(() => {
    if (!active || !ref.current) return;
    const config = animationSpec(layer);
    if (!config) return;
    const animation = ref.current.animate(config.frames, config.options);
    return () => animation.cancel();
  });
  useEffect(() => play(), [key, active, replay, eventId]);
  return (
    <div ref={ref} {...stylex.props(styles.animated)}>
      {children}
    </div>
  );
}
function LayerImage({
  layer,
  editing,
}: {
  layer: OverlayLayer;
  editing: boolean;
}) {
  const [status, setStatus] = useState("loading");
  return (
    <>
      {layer.source && (
        <img
          src={layer.source}
          alt={layer.name}
          draggable={false}
          referrerPolicy="no-referrer"
          onLoad={() => setStatus("loaded")}
          onError={() => setStatus("error")}
          {...stylex.props(
            styles.image,
            styles.fit(layer.fit ?? "contain"),
            status !== "loaded" && styles.hiddenImage,
          )}
        />
      )}
      {editing && status !== "loaded" && (
        <MediaStatus>
          {!layer.source
            ? "Set an image / GIF URL"
            : status === "error"
              ? "Image failed to load"
              : "Loading image…"}
        </MediaStatus>
      )}
    </>
  );
}

type LayerPresentation =
  | {
      mode: "studio";
      canEdit: boolean;
      playing: boolean;
      replay: number;
      previewEvent?: Activity;
      chatSampleTime?: number;
      obsSourceContent?: ReactNode;
    }
  | {
      mode: "broadcast";
      bindPlayer?: BindPlayer;
      widget?: WidgetValue;
      playback?: AlertPlayback;
      report?: (observation: RendererObservation) => void;
      chatContent?: ReactNode;
    };

export const LayerContent = memo(function LayerContent(
  props: LayerPresentation & {
    l: OverlayLayer;
    pluginData?: PluginData;
    overlayId: string;
    metrics?: MetricsSnapshot;
    externalChat?: readonly ExternalChatRow[];
    chatMessages?: ChatMessage[];
    chatConnected?: boolean;
    assetOrigin?: string;
    locked?: boolean;
    animationBudget?: number;
  },
) {
  const {
    l,
    pluginData,
    overlayId,
    metrics,
    externalChat,
    chatMessages = [],
    chatConnected = true,
    assetOrigin = "",
    locked = false,
    animationBudget,
  } = props;
  const studio = props.mode === "studio";
  const layerPlaying = studio && props.playing;
  const replay = studio ? props.replay : 0;
  const goal =
    l.kind === "progress" || l.kind === "text"
      ? resolveGoal(l, metrics)
      : undefined;
  if (!studio) {
    if (l.kind === "obs-source") return null;
    if (
      (l.kind === "timer" || l.kind === "counter") &&
      props.widget?.kind !== l.kind
    )
      return null;
    if (
      l.kind === "supporters" &&
      !l.text.trim() &&
      (props.widget?.kind !== "supporters" || !props.widget.rows.length)
    )
      return null;
  }
  return (
    <AnimatedContent
      layer={l}
      active={l.kind !== "alert" && (!studio || layerPlaying)}
      replay={replay}
    >
      <div
        {...stylex.props(
          styles.content,
          contentKindStyles[l.kind],
          styles.contentAppearance(
            l.color,
            ["frame", "alert"].includes(l.kind) ? "transparent" : l.fill,
            l.fontSize,
            designFontFamily(l.fontAsset) ?? type.family,
            l.kind === "ellipse" ? "50%" : l.radius,
            l.opacity,
          ),
          (l.kind === "frame" || (l.kind === "obs-source" && studio)) &&
            styles.frame(l.color),
          studio &&
            props.canEdit &&
            (locked ? styles.lockedCursor : styles.moveCursor),
        )}
      >
        {l.kind === "counter" ||
        l.kind === "timer" ||
        l.kind === "supporters" ? (
          <OverlayWidget
            layer={l}
            studio={studio}
            value={studio ? undefined : props.widget}
          />
        ) : l.kind === "obs-source" ? (
          ((studio && props.obsSourceContent) ?? (
            <span {...stylex.props(contentStyles.text, contentStyles.camera)}>
              {l.obsSource.inputName || "Choose a source"}
            </span>
          ))
        ) : l.kind === "plugin" ? (
          <PluginComponent
            layerId={JSON.stringify([overlayId, l.id])}
            bindPlayer={studio ? undefined : props.bindPlayer}
            origin={assetOrigin}
            component={l.plugin.manifest.components.find(
              (component) => component.id === l.plugin.componentId,
            )!}
            data={pluginData}
            editing={studio}
          />
        ) : l.kind === "chat" ? (
          ((!studio ? props.chatContent : undefined) ?? (
            <ChatLayer
              animationBudget={animationBudget}
              layer={l}
              external={externalChat}
              messages={chatMessages}
              connected={chatConnected}
              editing={studio}
              sampleTime={studio ? props.chatSampleTime : undefined}
              assetOrigin={assetOrigin}
            />
          ))
        ) : l.kind === "image" ? (
          <LayerImage
            key={l.source}
            layer={{ ...l, source: assetUrl(l.source, assetOrigin) }}
            editing={studio}
          />
        ) : l.kind === "progress" ? (
          <>
            <div
              {...stylex.props(
                styles.progress,
                styles.progressValue(l.color, goal?.fill ?? 0),
              )}
            />
            <span {...stylex.props(contentStyles.text)}>{goal?.caption}</span>
          </>
        ) : l.kind === "alert" ? (
          <AlertPlayer
            assetOrigin={assetOrigin}
            overlayId={overlayId}
            previewEvent={studio ? props.previewEvent : undefined}
            layer={{ ...l, source: assetUrl(l.source, assetOrigin) }}
            metrics={metrics}
            playback={studio ? undefined : props.playback}
            onObservation={studio ? undefined : props.report}
            editing={studio}
            playing={layerPlaying}
            replay={replay}
          />
        ) : l.kind === "frame" ? (
          studio ? (
            <span {...stylex.props(contentStyles.text, contentStyles.camera)}>
              CAMERA SOURCE
            </span>
          ) : null
        ) : (
          <span {...stylex.props(contentStyles.text)}>
            {goal?.caption ?? l.text}
          </span>
        )}
      </div>
    </AnimatedContent>
  );
});

const contentStyles = stylex.create({
  text: { position: "relative", maxWidth: "100%", overflow: "hidden" },
  camera: {
    color: canvasGuide.cameraLabel,
    fontSize: 17,
    fontWeight: 400,
    letterSpacing: 2,
    textAlign: "center",
    width: "100%",
  },
});
export const styles = stylex.create({
  animated: { width: "100%", height: "100%", pointerEvents: "none" },
  image: { width: "100%", height: "100%" },
  fit: (objectFit: "contain" | "cover" | "fill") => ({ objectFit }),
  hiddenImage: { visibility: "hidden" },
  content: {
    display: "flex",
    alignItems: "center",
    position: "relative",
    width: "100%",
    height: "100%",
  },
  contentAppearance: (
    color: string,
    backgroundColor: string,
    fontSize: number,
    fontFamily: string,
    borderRadius: number | string,
    opacity: number,
  ) => ({
    color,
    backgroundColor,
    fontSize,
    fontFamily,
    borderRadius,
    opacity,
  }),
  frame: (color: string) => ({
    borderWidth: 3,
    borderStyle: "solid",
    borderColor: color,
  }),
  lockedCursor: { cursor: "default" },
  moveCursor: { cursor: "move" },
  progress: {
    position: "absolute",
    inset: 0,
    height: "100%",
    opacity: 0.2,
    transitionProperty: "width",
    transitionDuration: {
      default: "300ms",
      "@media (prefers-reduced-motion: reduce)": "0ms",
    },
    transitionTimingFunction: "ease-out",
  },
  progressValue: (backgroundColor: string, percent: number) => ({
    backgroundColor,
    width: `${percent}%`,
  }),
});

const contentKindStyles = stylex.create({
  timer: { overflow: "hidden" },
  counter: { overflow: "hidden" },
  supporters: { overflow: "hidden" },
  text: {},
  rect: {},
  ellipse: {},
  frame: {},
  "obs-source": {},
  progress: {
    overflow: "hidden",
    paddingBlock: 14,
    paddingInline: 24,
    justifyContent: "center",
  },
  alert: { paddingBlock: 0, paddingInline: 0, justifyContent: "center" },
  image: { overflow: "hidden" },
  chat: { display: "block", overflow: "hidden" },
  plugin: {},
});
