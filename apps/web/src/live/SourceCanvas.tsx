import * as stylex from "@stylexjs/stylex";
import {
  type KeyboardEvent,
  type PointerEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { SourceGeometry, SourceRect } from "@stream3/contracts";
import { canvasView, gutter, labelGutter } from "../editor/canvas-view";
import { createFrameUpdate } from "../editor/frame-update";
import { geometryStyles } from "../rendering/geometry.stylex";
import { Button } from "../ui/Button";
import { canvasGuide, colors, shape, type } from "../ui/tokens.stylex";
import { dragSourceRect, type Aspect, type Grip } from "./source-framing";

const handles = [
  ["tl", "top left"],
  ["tr", "top right"],
  ["bl", "bottom left"],
  ["br", "bottom right"],
] as const;
type Gesture = {
  id: number;
  grip: Grip;
  x: number;
  y: number;
  scale: number;
  initial: SourceRect;
  aspect: Aspect;
};

export function SourceCanvas({
  geometry,
  rect,
  aspect,
  disabled,
  still,
  change,
}: {
  geometry: SourceGeometry;
  rect: SourceRect;
  aspect: Aspect;
  disabled: boolean;
  still?: string;
  change: (value: SourceRect) => void;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [paint] = useState(() => createFrameUpdate());
  const gesture = useRef<Gesture | null>(null);
  const [broken, setBroken] = useState(false);
  const canvas = geometry.canvas;
  const view = canvasView(size, canvas, null, "scene");
  const { scale } = view;
  const left = view.left - gutter;
  const top = view.top - labelGutter;
  useLayoutEffect(() => {
    const element = viewport.current!;
    const observer = new ResizeObserver(() => {
      setSize({ width: element.clientWidth, height: element.clientHeight });
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      paint.cancel();
    };
  }, [paint]);

  function start(event: PointerEvent<HTMLButtonElement>, grip: Grip) {
    if (disabled || gesture.current || event.button !== 0 || !event.isPrimary)
      return;
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = {
      id: event.pointerId,
      grip,
      x: event.clientX,
      y: event.clientY,
      scale,
      initial: rect,
      aspect,
    };
  }
  function move(event: PointerEvent<HTMLButtonElement>) {
    const drag = gesture.current;
    if (disabled || !drag || drag.id !== event.pointerId) return;
    const dx = (event.clientX - drag.x) / drag.scale;
    const dy = (event.clientY - drag.y) / drag.scale;
    paint.schedule(() =>
      change(
        dragSourceRect(drag.initial, canvas, drag.grip, dx, dy, drag.aspect),
      ),
    );
  }
  function finish(event: PointerEvent<HTMLButtonElement>) {
    const drag = gesture.current;
    if (!drag || drag.id !== event.pointerId) return;
    if (event.type === "pointerup" && !disabled) {
      move(event);
      paint.flush();
    } else {
      paint.cancel();
      change(drag.initial);
    }
    gesture.current = null;
  }
  function nudge(event: KeyboardEvent<HTMLButtonElement>, grip: Grip) {
    const direction = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }[event.key];
    if (!direction || disabled || gesture.current) return;
    event.preventDefault();
    event.stopPropagation();
    const step = event.shiftKey ? 10 : 1;
    change(
      dragSourceRect(
        rect,
        canvas,
        grip,
        direction[0] * step,
        direction[1] * step,
        aspect,
      ),
    );
  }
  function controls(grip: Grip) {
    return {
      disabled,
      onPointerDown: (event: PointerEvent<HTMLButtonElement>) =>
        start(event, grip),
      onPointerMove: move,
      onPointerUp: finish,
      onPointerCancel: finish,
      onLostPointerCapture: finish,
      onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) =>
        nudge(event, grip),
    };
  }
  const x = rect.x * scale - left,
    y = rect.y * scale - top;
  const width = rect.width * scale,
    height = rect.height * scale;
  return (
    <div ref={viewport} {...stylex.props(styles.viewport)}>
      <span {...stylex.props(styles.caption)}>
        Canvas · {canvas.width} × {canvas.height}
      </span>
      <div
        {...stylex.props(
          styles.stage,
          geometryStyles.box(
            -left,
            -top,
            canvas.width * scale,
            canvas.height * scale,
          ),
        )}
      />
      <Button
        {...controls("move")}
        aria-label="Move source"
        title="Move source with the arrow keys"
        variant="quiet"
        xstyle={[
          styles.control,
          styles.source,
          geometryStyles.box(x, y, width, height),
        ]}
      >
        {still && !broken ? (
          <img
            alt=""
            draggable={false}
            src={still}
            onError={() => setBroken(true)}
            {...stylex.props(styles.still)}
          />
        ) : (
          <span {...stylex.props(styles.placeholder)}>
            {geometry.enabled ? "Source" : "Hidden"}
          </span>
        )}
      </Button>
      <div
        aria-hidden="true"
        {...stylex.props(
          styles.guides,
          geometryStyles.box(
            -left,
            -top,
            canvas.width * scale,
            canvas.height * scale,
          ),
        )}
      />
      {handles.map(([grip, label]) => (
        <Button
          key={grip}
          {...controls(grip)}
          aria-label={"Resize " + label}
          title={"Resize " + label + " with the arrow keys"}
          variant="quiet"
          xstyle={[
            styles.control,
            styles.handle,
            grip === "tr" || grip === "bl" ? styles.reverse : null,
            geometryStyles.box(
              x + (grip.endsWith("r") ? width : 0) - 13,
              y + (grip.startsWith("b") ? height : 0) - 13,
              26,
              26,
            ),
          ]}
        />
      ))}
    </div>
  );
}
const styles = stylex.create({
  viewport: {
    position: "relative",
    overflow: "hidden",
    minWidth: 0,
    height: "clamp(230px, min(40vw, 52dvh), 420px)",
    backgroundColor: colors["--input"],
    borderRadius: shape.control,
    userSelect: "none",
  },
  caption: {
    position: "absolute",
    left: 0,
    top: 7,
    width: "100%",
    textAlign: "center",
    color: colors["--muted"],
    fontSize: type.caption,
    fontVariantNumeric: "tabular-nums",
  },
  stage: {
    position: "absolute",
    backgroundColor: canvasGuide.empty,
    outline: "1px solid " + colors["--line"],
  },
  guides: {
    position: "absolute",
    pointerEvents: "none",
    opacity: 0.4,
    "::before": {
      content: "",
      position: "absolute",
      top: "50%",
      left: 0,
      width: "100%",
      borderTopWidth: 1,
      borderTopStyle: "dashed",
      borderTopColor: canvasGuide.outline,
    },
    "::after": {
      content: "",
      position: "absolute",
      left: "50%",
      top: 0,
      height: "100%",
      borderLeftWidth: 1,
      borderLeftStyle: "dashed",
      borderLeftColor: canvasGuide.outline,
    },
  },
  control: {
    position: "absolute",
    minWidth: 0,
    minHeight: 0,
    maxWidth: "none",
    borderRadius: 0,
    borderWidth: 0,
    paddingBlock: 0,
    paddingInline: 0,
    touchAction: "none",
    backgroundColor: {
      default: "transparent",
      ":hover:not(:disabled)": "transparent",
    },
  },
  source: {
    cursor: "move",
    overflow: "hidden",
    outline: {
      default: "2px solid " + canvasGuide.selected,
      ":focus-visible": "2px solid " + canvasGuide.edge,
    },
    outlineOffset: 0,
    backgroundColor: {
      default: colors["--hover"],
      ":hover:not(:disabled)": colors["--hover"],
    },
  },
  placeholder: { color: colors["--muted"], fontSize: type.label },
  still: {
    display: "block",
    width: "100%",
    height: "100%",
    objectFit: "fill",
    pointerEvents: "none",
  },
  handle: {
    cursor: "nwse-resize",
    "::after": {
      content: "",
      width: 9,
      height: 9,
      borderRadius: 2,
      borderWidth: 1,
      borderStyle: "solid",
      borderColor: canvasGuide.empty,
      backgroundColor: canvasGuide.selected,
    },
  },
  reverse: { cursor: "nesw-resize" },
});
