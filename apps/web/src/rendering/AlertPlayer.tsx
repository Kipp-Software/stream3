import * as stylex from "@stylexjs/stylex";
import { MediaStatus } from "../ui/MediaStatus";
import {
  useCallback,
  useEffectEvent,
  useLayoutEffect,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  type Activity,
  type OverlayLayer,
  type MetricsSnapshot,
  type AlertPlayback,
  type RendererObservation,
  type AlertPresentation as HostPresentation,
  assetUrl,
} from "@stream3/contracts";

import confetti from "canvas-confetti";
import { presentAlert } from "./alert-presentation";
import { animationKey } from "./animation";
import { alertCaption, previewActivity } from "./alerts";

export function AlertPlayer({
  layer,
  onObservation,
  editing,
  playing,
  replay,
  metrics,
  playback,
  overlayId,
  previewEvent,
  assetOrigin = "",
}: {
  onObservation?: (observation: RendererObservation) => void;
  assetOrigin?: string;
  layer: OverlayLayer;
  editing: boolean;
  playing: boolean;
  replay: number;
  metrics?: MetricsSnapshot;
  playback?: AlertPlayback;
  overlayId?: string;
  previewEvent?: Activity;
}) {
  const [previewDone, setPreviewDone] = useState("");
  const [completed, setCompleted] = useState("");
  const presentation =
    editing || playback?.paused
      ? undefined
      : playback?.active.find(
          (item) => item.overlayId === overlayId && item.layer.id === layer.id,
        );
  useEffect(() => {
    if (layer.source) {
      const image = new Image();
      image.src = layer.source;
    }
  }, [layer.source]);
  const previewId = `preview-${replay}`;
  // Turning preview off rearms the same replay ID.
  if (!playing && previewDone) setPreviewDone("");
  const event = editing
    ? playing && previewDone !== previewId
      ? {
          ...(previewEvent ?? previewActivity(layer.alert)),
          id: previewId,
        }
      : undefined
    : presentation &&
        completed !== `${presentation.id}:${presentation.startedAt}`
      ? presentation.event
      : undefined;
  if (!event && (!editing || playing)) return null;
  return (
    <AlertPresentation
      key={event?.id ?? "design"}
      layer={
        presentation
          ? {
              ...presentation.layer,
              source: assetUrl(presentation.layer.source, assetOrigin),
            }
          : layer
      }
      timeline={presentation}
      onObservation={onObservation}
      event={event}
      editing={editing}
      previewEvent={previewEvent}
      metrics={metrics}
      onComplete={() =>
        editing
          ? setPreviewDone(previewId)
          : setCompleted(
              presentation
                ? `${presentation.id}:${presentation.startedAt}`
                : "",
            )
      }
    />
  );
}
function AlertPresentation({
  layer,
  event,
  editing,
  onComplete,
  metrics,
  previewEvent,
  timeline,
  onObservation,
}: {
  timeline?: HostPresentation;
  onObservation?: (observation: RendererObservation) => void;
  layer: OverlayLayer;
  previewEvent?: Activity;
  event?: Activity;
  editing: boolean;
  onComplete: () => void;
  metrics?: MetricsSnapshot;
}) {
  const body = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLCanvasElement>(null);
  const done = useRef(onComplete);
  useLayoutEffect(() => {
    done.current = onComplete;
  });
  const observation = useRef(onObservation);
  useLayoutEffect(() => {
    observation.current = onObservation;
  });
  const timelineId = timeline?.id;
  const startedAt = timeline?.startedAt;
  const report = useCallback(
    (status: RendererObservation["status"]) => {
      if (timelineId && startedAt !== undefined)
        observation.current?.({
          id: timelineId,
          startedAt,
          status,
        });
    },
    [timelineId, startedAt],
  );
  const [media, setMedia] = useState(layer.source ? "loading" : "ready");
  const [phase, setPhase] = useState("waiting");
  const motion = animationKey(layer);
  useEffect(() => {
    report("loading");
  }, [report]);
  const eventId = event?.id;
  useEffect(() => {
    if (!eventId || media !== "loading") return;
    const timeout = setTimeout(() => {
      setMedia("error");
      report("failed");
      done.current();
    }, 5000);
    return () => clearTimeout(timeout);
  }, [eventId, media, report]);
  const startPresentation = useEffectEvent(() => {
    if (!event || media !== "ready" || !body.current || !canvas.current) return;
    const node = body.current;
    const fire = confetti.create(canvas.current, {
      resize: false,
      useWorker: false,
    });
    report("presented");
    return presentAlert({
      node,
      fire,
      layer,
      timeline,
      onPhase: setPhase,
      onComplete: () => {
        report("completed");
        done.current();
      },
    });
  });
  useEffect(
    () => startPresentation(),
    [eventId, media, motion, timeline?.startedAt],
  );
  return (
    <div
      {...stylex.props(styles.runtime)}
      data-alert-phase={phase}
      data-alert-id={timeline?.id}
      data-alert-started-at={timeline?.startedAt}
    >
      <canvas
        ref={canvas}
        width={1920}
        height={1080}
        {...stylex.props(styles.confetti, styles.position(-layer.x, -layer.y))}
        aria-hidden="true"
      />
      <div
        ref={body}
        {...stylex.props(
          styles.presentation,
          !!layer.source && styles.withMedia,
          !!event && media !== "ready" && styles.hidden,
          styles.surface(layer.fill, layer.radius),
        )}
      >
        {layer.source && (
          <img
            src={layer.source}
            alt={layer.name}
            draggable={false}
            referrerPolicy="no-referrer"
            {...stylex.props(styles.image, styles.fit(layer.fit ?? "contain"))}
            onLoad={() => setMedia("ready")}
            onError={() => {
              report("failed");
              setMedia("error");
              if (event) done.current();
            }}
          />
        )}
        <span
          {...stylex.props(
            styles.caption,
            layer.captionShadow && styles.captionShadow,
          )}
        >
          {alertCaption(layer, event ?? previewEvent, metrics)}
        </span>
      </div>
      {editing && media !== "ready" && (
        <MediaStatus>
          {media === "error"
            ? "Alert image failed to load"
            : "Loading alert image…"}
        </MediaStatus>
      )}
    </div>
  );
}

const styles = stylex.create({
  runtime: { position: "relative", width: "100%", height: "100%" },
  confetti: {
    position: "absolute",
    width: 1920,
    height: 1080,
    pointerEvents: "none",
    zIndex: 20,
  },
  position: (left: number, top: number) => ({ left, top }),
  presentation: {
    width: "100%",
    height: "100%",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    paddingBlock: 14,
    paddingInline: 24,
    opacity: 1,
  },
  withMedia: { flexDirection: "column", paddingBlock: 0, paddingInline: 0 },
  hidden: { opacity: 0 },
  surface: (backgroundColor: string, borderRadius: number) => ({
    backgroundColor,
    borderRadius,
  }),
  image: {
    display: "block",
    height: "calc(100% - 64px)",
    width: "100%",
    minHeight: 0,
    borderRadius: 24,
  },
  fit: (objectFit: "contain" | "cover" | "fill") => ({ objectFit }),
  captionShadow: {
    textShadow: "1px 1px 0 #000, 2px 2px 0 #000, 3px 3px 0 #000",
  },
  caption: {
    flexShrink: 0,
    textAlign: "center",
    paddingBlock: 8,
    paddingInline: 20,
    borderRadius: 14,
  },
});
