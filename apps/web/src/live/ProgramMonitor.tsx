import * as stylex from "@stylexjs/stylex";
import {
  ArrowUpRight,
  Maximize2,
  Monitor,
  Pause,
  Play,
  Plus,
  Smartphone,
} from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  verticalSizes,
  type Destination,
  type ObsState,
  type VerticalLayout,
} from "@stream3/contracts";
import { Button, IconButton } from "../ui/Button";
import { Dialog, DialogFooter } from "../ui/Dialog";
import { feedStyles } from "./feed.styles";
import { colors, space, type } from "../ui/tokens.stylex";
import { PortraitComposition } from "./PortraitComposition";
import type { Request } from "./shared";
import { useProgramFrames } from "./useProgramFrames";
import { programSize, type ProgramPicture } from "./program-picture";
import { sourceInventoryCount } from "./model";

function PreviewStatus({
  since,
  paused,
  message,
}: {
  since: number;
  paused: boolean;
  message?: string;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const age = Math.max(0, Math.floor((now - since) / 1000));
  return (
    <span
      {...stylex.props(styles.age)}
      title={message ?? "Only the preview is paused. Your output continues."}
    >
      {paused ? "Paused" : "Retrying"} · {age}s
    </span>
  );
}

function Portrait({
  layout,
  picture,
}: {
  layout: VerticalLayout;
  picture?: ProgramPicture;
}) {
  const { width, height } = verticalSizes[layout.size];
  return (
    <svg
      {...stylex.props(styles.image)}
      role="img"
      aria-label="Saved portrait crop"
      viewBox={`0 0 ${width} ${height}`}
    >
      <PortraitComposition
        frame={<canvas ref={picture?.attach} {...programSize} />}
        layout={layout}
        sourceSize={programSize}
      />
    </svg>
  );
}

export function ProgramMonitor({
  obs,
  online,
  layout,
  targets,
  request,
  onConnectObs,
  onCreateSource,
  children,
}: {
  obs: ObsState;
  online: boolean;
  layout?: VerticalLayout;
  targets: readonly Destination[];
  request: Request;
  onConnectObs: () => void;
  onCreateSource?: () => void;
  children?: ReactNode;
}) {
  const connected = online && obs.connected;
  const [expanded, setExpanded] = useState(false);
  const [inView, setInView] = useState(false);
  const monitor = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    // Touching the viewport edge can count as intersecting at zero area.
    // A positive threshold also wakes the monitor on its first visible pixel.
    const observer = new IntersectionObserver(
      ([entry]) =>
        setInView(entry.isIntersecting && entry.intersectionRatio > 0),
      { threshold: Number.EPSILON },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const supported = obs.availableRequests.includes("GetProgramFrame");
  const empty = online && sourceInventoryCount(obs) === 0 && !!onCreateSource;
  const session =
    connected && supported && obs.currentScene && !empty
      ? (obs.connectionToken ?? "")
      : null;
  const { preview, toggle, picture } = useProgramFrames(
    session,
    request,
    inView || expanded,
  );
  const frame = preview.frame;
  const scene = frame?.scene || obs.currentScene;
  const paused = preview.state === "paused";
  const status = frame && (paused || preview.state === "failed") && (
    <PreviewStatus
      paused={paused}
      since={preview.since}
      message={paused ? undefined : preview.message}
    />
  );
  const playback = frame && (
    <IconButton
      variant="quiet"
      label={paused ? "Resume program preview" : "Pause program preview"}
      title={
        paused
          ? "Resume program preview"
          : "Pause preview only. Output continues."
      }
      disabled={preview.state === "failed"}
      onClick={toggle}
    >
      {paused ? <Play size={13} /> : <Pause size={13} />}
    </IconButton>
  );
  const [preference, setPreference] = useState<boolean | null>(null);
  const visible =
    !!layout && (preference ?? targets.some((d) => d.feed !== "program"));
  const landscape = (active: boolean) =>
    frame ? (
      <canvas
        {...stylex.props(styles.image)}
        ref={active ? picture.attach : undefined}
        {...programSize}
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Reuse the same drawing surface for every frame while exposing one named image.
        role="img"
        aria-label={`Program · ${frame.scene}`}
      />
    ) : (
      <div {...stylex.props(styles.placeholder)}>
        <Monitor size={19} />
        {!online ? (
          "Waiting for studio…"
        ) : !obs.connected ? (
          <Button size="small" onClick={onConnectObs}>
            Check engine <ArrowUpRight size={12} />
          </Button>
        ) : !obs.currentScene ? (
          "Choose a scene under Scenes."
        ) : empty && onCreateSource ? (
          <>
            Add a camera, screen or other source to get started.
            <Button size="small" onClick={onCreateSource}>
              <Plus size={13} /> Add source
            </Button>
          </>
        ) : !supported ? (
          "Preview unavailable. Check the production engine."
        ) : preview.state === "failed" ? (
          <>
            {preview.message} Retrying preview…
            <Button size="small" onClick={onConnectObs}>
              Check engine <ArrowUpRight size={12} />
            </Button>
          </>
        ) : (
          "Loading preview…"
        )}
      </div>
    );
  const portrait = (active: boolean) =>
    visible && frame && layout ? (
      <Portrait layout={layout} picture={active ? picture : undefined} />
    ) : (
      <div {...stylex.props(styles.placeholder)}>
        <Smartphone size={18} />
        {!visible ? "Portrait off" : "Waiting for preview"}
      </div>
    );
  const views = (dialog: boolean) => (
    <div {...stylex.props(styles.pair)} ref={dialog ? undefined : monitor}>
      <div {...stylex.props(styles.landscape)}>
        {landscape(dialog === expanded)}
      </div>
      <div {...stylex.props(styles.portrait)}>
        {portrait(dialog === expanded)}
      </div>
    </div>
  );
  const portraitAction = "Preview saved portrait crop";
  return (
    <>
      <div {...stylex.props(feedStyles.heading, styles.heading)}>
        <Monitor size={14} />
        <h2 {...stylex.props(feedStyles.title)}>Program</h2>
        <span
          {...stylex.props(styles.scene)}
          title={connected ? scene : undefined}
        >
          {connected ? scene : ""}
        </span>
        {status}
        {playback}
        {layout && (
          <Button
            size="small"
            variant="quiet"
            aria-label="Portrait preview"
            disabled={!connected}
            title={visible ? "Hide portrait preview" : portraitAction}
            aria-pressed={visible}
            xstyle={visible ? styles.selected : undefined}
            onClick={() => setPreference(!visible)}
          >
            <Smartphone size={14} />
            <span {...stylex.props(styles.portraitLabel)}>Portrait</span>
          </Button>
        )}
        {children}
        <IconButton
          variant="quiet"
          label="Expand Program"
          disabled={!frame}
          onClick={() => setExpanded(true)}
        >
          <Maximize2 size={13} />
        </IconButton>
      </div>
      {views(false)}
      {expanded && (
        <Dialog
          title={connected ? `Program · ${scene}` : "Program"}
          onClose={() => setExpanded(false)}
          dismissOnOutsidePress
          xstyle={styles.expanded}
        >
          {visible ? (
            views(true)
          ) : (
            <div {...stylex.props(styles.landscape)}>{landscape(true)}</div>
          )}
          {frame && (
            <DialogFooter xstyle={styles.caption}>
              {visible && "Saved portrait crop"}
              {status}
              {playback}
            </DialogFooter>
          )}
        </Dialog>
      )}
    </>
  );
}
const styles = stylex.create({
  heading: { gap: space.xs, paddingInline: space.sm },
  scene: {
    marginInlineStart: space.xs,
    flex: 1,
    minWidth: 0,
    overflow: "hidden",
    whiteSpace: "nowrap",
    textOverflow: "ellipsis",
    fontSize: type.label,
  },
  age: {
    fontSize: type.caption,
    fontVariantNumeric: "tabular-nums",
    color: colors["--warning"],
    whiteSpace: "nowrap",
  },
  selected: { backgroundColor: colors["--hover"], color: colors["--text"] },
  portraitLabel: {
    display: { default: "inline", "@container (max-width: 480px)": "none" },
  },
  // With a common height, the widths of the two complete frames are in a 256:81 ratio.
  pair: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 256fr) minmax(0, 81fr)",
    gap: space.md,
    flexShrink: 0,
  },
  landscape: {
    aspectRatio: "16 / 9",
    position: "relative",
    backgroundColor: colors["--input"],
    minWidth: 0,
  },
  portrait: {
    aspectRatio: "9 / 16",
    position: "relative",
    backgroundColor: colors["--raised"],
    minWidth: 0,
  },
  image: {
    display: "block",
    position: "absolute",
    inset: 0,
    width: "100%",
    height: "100%",
    objectFit: "contain",
  },
  placeholder: {
    position: "absolute",
    inset: 0,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "column",
    gap: space.sm,
    color: colors["--muted"],
    fontSize: type.label,
    textAlign: "center",
    paddingInline: space.sm,
    overflowWrap: "anywhere",
    overflowY: "auto",
  },
  expanded: { width: "min(94vw, calc((100dvh - 148px) * 16 / 9 + 42px))" },
  caption: {
    marginTop: space.md,
    color: colors["--muted"],
    fontSize: type.label,
  },
});
