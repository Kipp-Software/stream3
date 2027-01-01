import { focusStyles } from "../ui/focus.styles";
import * as stylex from "@stylexjs/stylex";
import {
  useLayoutEffect,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { colors } from "../ui/tokens.stylex";
import { Slider } from "../ui/Slider";
import { Text } from "../ui/Text";
import { createSourceFramingGesture } from "./source-framing-gesture";
import {
  defaultSourceFraming,
  sourceFramingWindow,
  type SourceFraming,
  type SourceLayer,
  type SourceSize,
} from "./obs-source-preview";

type Props = {
  layer: SourceLayer;
  frame?: SourceSize;
  disabled?: boolean;
  change: (framing: SourceFraming) => void;
  begin?: () => void;
  end?: () => void;
};

/** One history gesture per drag or wheel burst; pending paint is flushed before completion. */
function useFramingGesture(props: Props, mode: "feed" | "map", active = true) {
  const root = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  useLayoutEffect(() => {
    latest.current = props;
  });
  const hasFrame = !!props.frame;
  const [gesture] = useState(() => createSourceFramingGesture());
  useEffect(() => () => gesture.dispose(), [gesture]);
  useEffect(() => {
    if (!active || props.disabled || !hasFrame) gesture.finish();
  }, [active, props.disabled, hasFrame, gesture]);
  useEffect(() => () => gesture.finish(), [props.layer.id, gesture]);
  useEffect(() => {
    const element = root.current;
    if (!element || !active || props.disabled || !hasFrame) return;
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || gesture.dragging) return;
      event.preventDefault();
      event.stopPropagation();
      element.focus();
      const current = latest.current;
      const delta =
        event.deltaY *
        (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 160 : 1);
      gesture.wheel(current, delta);
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, [active, props.disabled, hasFrame, gesture]);
  return {
    ref: root,
    onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => {
      if (!active || props.disabled || !props.frame || event.button !== 0)
        return;
      event.preventDefault();
      event.stopPropagation();
      gesture.finish();
      event.currentTarget.focus();
      const rect = (
        mode === "map"
          ? root.current?.querySelector("[data-source-area]")
          : root.current
      )?.getBoundingClientRect();
      if (!rect?.width || !rect.height) return;
      gesture.startDrag(props, {
        pointerId: event.pointerId,
        frame: props.frame,
        mode,
        x: event.clientX,
        y: event.clientY,
        width: rect.width,
        height: rect.height,
      });
      event.currentTarget.focus();
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove: (event: React.PointerEvent<HTMLDivElement>) => {
      if (!gesture.dragging) return;
      event.stopPropagation();
      gesture.move(event.pointerId, event.clientX, event.clientY);
    },
    onPointerUp: (event: React.PointerEvent<HTMLDivElement>) => {
      if (gesture.dragging) {
        event.stopPropagation();
        gesture.finish();
        if (event.currentTarget.hasPointerCapture(event.pointerId))
          event.currentTarget.releasePointerCapture(event.pointerId);
      }
    },
    onBlur: gesture.finish,
    onPointerCancel: gesture.finish,
    onLostPointerCapture: gesture.finish,
    onKeyDown: (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (
        !active ||
        props.disabled ||
        !props.frame ||
        !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      const framing = props.layer.obsSource.framing ?? defaultSourceFraming;
      const step = event.shiftKey ? 10 : 1;
      const axis =
        event.key === "ArrowLeft" || event.key === "ArrowRight"
          ? "horizontal"
          : "vertical";
      props.change({
        ...framing,
        [axis]: Math.max(
          0,
          Math.min(
            100,
            framing[axis] +
              (event.key === "ArrowLeft" || event.key === "ArrowUp"
                ? -step
                : step),
          ),
        ),
      });
    },
  };
}

export function SourceFramingFeed(
  props: Props & {
    selected: boolean;
    active: boolean;
    onActiveChange: (active: boolean) => void;
    children: ReactNode;
  },
) {
  const { active: requestedActive, selected, onActiveChange } = props;
  const active = requestedActive && selected && !props.disabled;
  const gesture = useFramingGesture(props, "feed", active);
  useEffect(() => {
    if (requestedActive && !selected) onActiveChange(false);
  }, [requestedActive, selected, onActiveChange]);
  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- This two-dimensional pan surface implements pointer and arrow-key manipulation; native sliders cannot represent both axes.
    <div
      {...gesture}
      role="application"
      aria-roledescription="source pan control"
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Focus enables the documented arrow-key pan controls for the selected source.
      tabIndex={props.selected && !props.disabled ? 0 : undefined}
      aria-label="Reposition source feed"
      {...stylex.props(styles.feed, active && styles.active)}
      onDoubleClick={(event) => {
        if (props.disabled || !props.frame) return;
        event.stopPropagation();
        props.onActiveChange(true);
        event.currentTarget.focus();
      }}
      onKeyDown={(event) => {
        if (
          !active &&
          !props.disabled &&
          props.frame &&
          event.key === "Enter"
        ) {
          event.preventDefault();
          event.stopPropagation();
          props.onActiveChange(true);
          return;
        }
        if (active && event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          props.onActiveChange(false);
        } else gesture.onKeyDown(event);
      }}
    >
      {props.children}
    </div>
  );
}

export function SourceFramingMap(props: Props) {
  const gesture = useFramingGesture(props, "map");
  const view = props.frame && sourceFramingWindow(props.frame, props.layer);
  const zoom = props.layer.obsSource.framing?.zoom ?? 1;
  return (
    <div>
      <div {...stylex.props(styles.controls)}>
        <div
          {...gesture}
          role="application"
          aria-label="Source framing map. Drag the viewport box or use arrow keys to reposition."
          tabIndex={props.disabled || !view ? -1 : 0}
          {...stylex.props(
            styles.map,
            focusStyles.visible,
            props.disabled && styles.disabled,
          )}
        >
          {view ? (
            <svg
              width="100%"
              height="100%"
              viewBox={`0 0 ${view.width} ${view.height}`}
              aria-hidden="true"
            >
              <rect
                data-source-area=""
                width={view.width}
                height={view.height}
                {...stylex.props(styles.area)}
              />
              {Array.from({ length: 7 }, (_, i) => (
                <g key={i}>
                  <line
                    x1={((i + 1) * view.width) / 8}
                    x2={((i + 1) * view.width) / 8}
                    y1={0}
                    y2={view.height}
                    {...stylex.props(styles.line)}
                  />
                  <line
                    y1={((i + 1) * view.height) / 8}
                    y2={((i + 1) * view.height) / 8}
                    x1={0}
                    x2={view.width}
                    {...stylex.props(styles.line)}
                  />
                </g>
              ))}
              <rect
                x={view.x * view.width}
                y={view.y * view.height}
                width={view.w * view.width}
                height={view.h * view.height}
                {...stylex.props(styles.box)}
              />
            </svg>
          ) : (
            <Text tone="muted" size="small">
              {props.frame
                ? "Check the crop and zoom."
                : props.layer.obsSource.inputUuid
                  ? "Framing needs a source preview."
                  : "Choose a source to frame it."}
            </Text>
          )}
        </div>
        <div {...stylex.props(styles.zoom)}>
          <Slider
            orientation="vertical"
            aria-label="Source zoom"
            min={1}
            max={4}
            step={0.01}
            value={zoom}
            disabled={props.disabled || !view}
            onPointerDown={(event) => {
              event.currentTarget
                .querySelector<HTMLElement>('[role="slider"]')
                ?.focus();
              props.begin?.();
            }}
            onBlur={props.end}
            onPointerCancel={props.end}
            onLostPointerCapture={props.end}
            onValueCommitted={props.end}
            onValueChange={(zoom) =>
              props.change({
                ...defaultSourceFraming,
                ...props.layer.obsSource.framing,
                zoom,
              })
            }
          />
          <Text size="small">{Math.round(zoom * 100)}%</Text>
        </div>
      </div>
      <Text as="p" tone="muted" size="small">
        The box shows the visible part of the cropped feed.
      </Text>
    </div>
  );
}
const styles = stylex.create({
  feed: { position: "absolute", inset: 0, pointerEvents: "auto" },
  active: {
    cursor: "grab",
    touchAction: "none",
  },
  controls: { display: "flex", gap: 12, alignItems: "stretch" },
  map: {
    height: 150,
    flex: 1,
    minWidth: 0,
    paddingBlock: 8,
    paddingInline: 8,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors["--line"],
    borderRadius: 4,
    backgroundColor: colors["--input"],
    cursor: "grab",
    touchAction: "none",
  },
  disabled: { opacity: 0.5, cursor: "default" },
  zoom: {
    width: 44,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: 6,
  },
  area: {
    fill: colors["--panel"],
    stroke: colors["--line"],
    strokeWidth: 1,
    vectorEffect: "non-scaling-stroke",
  },
  line: {
    stroke: colors["--line"],
    strokeWidth: 1,
    vectorEffect: "non-scaling-stroke",
  },
  box: {
    fill: colors["--hover"],
    stroke: colors["--accent"],
    strokeWidth: 2,
    vectorEffect: "non-scaling-stroke",
  },
});
