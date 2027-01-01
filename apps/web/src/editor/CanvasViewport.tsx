import * as stylex from "@stylexjs/stylex";
import { useLayoutEffect, useRef, useState, type ComponentProps } from "react";
import {
  layerVisible,
  selectionBounds,
  selectionLayers,
} from "@stream3/contracts";
import { Moon, Sun, ZoomIn } from "lucide-react";
import { SegmentedControl } from "../ui/SegmentedControl";
import { colors, space, type } from "../ui/tokens.stylex";
import { OverlayCanvas } from "./OverlayCanvas";
import {
  backdrops,
  canvasView,
  gutter,
  labelGutter,
  type Backdrop,
  type CanvasZoom,
} from "./canvas-view";

const backdropOptions = backdrops.map(({ value, label }) => {
  const Icon = value === "dark" ? Moon : Sun;
  return {
    value,
    label: `${label} backdrop`,
    icon: <Icon size={15} aria-hidden="true" />,
  };
});

export function BackdropToggle({
  value,
  onChange,
}: {
  value: Backdrop;
  onChange: (value: Backdrop) => void;
}) {
  return (
    <SegmentedControl
      label="Backdrop"
      options={backdropOptions}
      value={value}
      onValueChange={onChange}
    />
  );
}

export function CanvasViewport(
  props: Omit<
    ComponentProps<typeof OverlayCanvas>,
    "presentation" | "backdrop" | "workspaceScale"
  >,
) {
  const { overlay, selection, selected } = props;
  const viewport = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState<CanvasZoom>("scene");
  const [backdrop, setBackdrop] = useState<Backdrop>("dark");
  const layers = selectionLayers(
    overlay,
    selection ?? (selected ? [selected] : []),
  );
  const bounds = layers.some((layer) => layerVisible(overlay, layer))
    ? selectionBounds(layers)
    : null;
  const dimensions = bounds ?? overlay;
  const mode = zoom === "selection" && !bounds ? "scene" : zoom;
  // Keep the coordinate system fixed from pointer down until the final drag update.
  const [gesture, setGesture] = useState<ReturnType<typeof canvasView>>();
  const view = gesture ?? canvasView(size, overlay, bounds, mode);
  const { scale, left, top } = view;
  useLayoutEffect(() => {
    const element = viewport.current!;
    const observer = new ResizeObserver(() => {
      const { clientWidth: width, clientHeight: height } = element;
      if (width && height)
        setSize((last) =>
          last.width === width && last.height === height
            ? last
            : { width, height },
        );
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    viewport.current!.scrollTo(left, top);
  }, [left, top, scale]);
  return (
    <>
      <div data-canvas-view-controls="" {...stylex.props(styles.controls)}>
        <span {...stylex.props(styles.size)}>
          <ZoomIn size={14} aria-hidden="true" />
          {dimensions.width} × {dimensions.height} px
        </span>
        <SegmentedControl
          label="Canvas zoom"
          value={mode}
          onValueChange={setZoom}
          options={[
            { value: "scene", label: "Fit scene" },
            { value: "selection", label: "Fit selection", disabled: !bounds },
            { value: "actual", label: "100%" },
          ]}
        />
        <BackdropToggle value={backdrop} onChange={setBackdrop} />
      </div>
      <div
        ref={viewport}
        data-canvas-viewport=""
        {...stylex.props(styles.viewport)}
      >
        <div
          {...stylex.props(
            styles.frame(overlay.width * scale, gutter, labelGutter),
          )}
        >
          <OverlayCanvas
            {...props}
            presentation="workspace"
            backdrop={backdrop}
            workspaceScale={scale}
            onGestureStart={() => {
              setGesture(view);
              props.onGestureStart?.();
            }}
            onGestureEnd={() => {
              setGesture(undefined);
              props.onGestureEnd?.();
            }}
          />
        </div>
      </div>
    </>
  );
}

const styles = stylex.create({
  controls: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: space.md,
    color: colors["--muted"],
    fontSize: type.label,
  },
  size: {
    display: "flex",
    alignItems: "center",
    gap: space.sm,
    marginInlineEnd: "auto",
    fontVariantNumeric: "tabular-nums",
  },
  viewport: {
    flex: 1,
    minHeight: 180,
    minWidth: 0,
    display: "flex",
    overflow: "auto",
    overscrollBehavior: "contain",
    overflowAnchor: "none",
  },
  // Limit scrollable bounds to the scaled scene and its selection handles.
  frame: (width: number, inset: number, labelInset: number) => ({
    width,
    boxSizing: "content-box",
    marginBlock: "auto",
    marginInline: "auto",
    flexShrink: 0,
    overflow: "clip",
    paddingTop: labelInset,
    paddingBottom: inset,
    paddingInline: inset,
  }),
});
