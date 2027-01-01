import { PortraitComposition } from "./PortraitComposition";
import * as stylex from "@stylexjs/stylex";
import {
  colors,
  canvasGuide,
  controls,
  space,
  shape,
  type,
} from "../ui/tokens.stylex";
import { NumberField } from "../ui/NumberField";
import { Listbox, ListboxItem } from "../ui/Listbox";
import { Fieldset } from "../ui/Fieldset";
import { ActionGroup } from "../ui/ActionGroup";
import { SaveStatus } from "../ui/SaveStatus";
import { OperationError } from "../ui/OperationError";
import { Text } from "../ui/Text";
import { Select } from "../ui/Select";
import { Dialog, DialogFooter } from "../ui/Dialog";
import { Field, Input } from "../ui/Field";
import { Button, IconButton } from "../ui/Button";
import {
  useLayoutEffect,
  useEffect,
  useReducer,
  useRef,
  useState,
  type PointerEvent,
  type KeyboardEvent,
} from "react";
import * as Schema from "effect/Schema";
import {
  ArrowDown,
  ArrowUp,
  Plus,
  RefreshCw,
  Redo2,
  Trash2,
  Undo2,
} from "lucide-react";
import {
  defaultVerticalLayout,
  verticalSizes,
  VerticalLayoutSchema,
  type ApiRequest,
  type LayoutRect,
  type VerticalLayout,
} from "@stream3/contracts";
import {
  boundedRect,
  layoutHistory,
  layoutReducer,
  sameLayout,
  VerticalDraftSchema,
} from "./vertical-layout";

type Region = VerticalLayout["regions"][number];
type Plane = "source" | "target";
const decodeRecovery = Schema.decodeUnknownSync(
  Schema.Struct({ revision: Schema.Number, layout: VerticalDraftSchema }),
);
export function VerticalLayoutEditor({
  initial,
  revision,
  hostId,
  request,
  onClose,
}: {
  initial: VerticalLayout;
  revision: number;
  hostId: string;
  request: ApiRequest;
  onClose: () => void;
}) {
  const storageKey = `stream3.vertical.${hostId}`;
  const [recovery] = useState(() => {
    try {
      const stored = localStorage.getItem(storageKey);
      if (!stored) return null;
      const saved = decodeRecovery(JSON.parse(stored));
      return sameLayout(saved.layout, initial) ? null : saved;
    } catch {
      return null;
    }
  });
  const [base, setBase] = useState({
    revision: recovery?.revision ?? revision,
    layout: initial,
  });
  const [history, dispatch] = useReducer(
    layoutReducer,
    recovery?.layout ?? initial,
    layoutHistory,
  );
  const layout = history.present;
  const [selected, setSelected] = useState(layout.regions[0].id);
  const region =
    layout.regions.find((item) => item.id === selected) ?? layout.regions[0];
  const [frame, setFrame] = useState("");
  const [sourceSize, setSourceSize] = useState({ width: 640, height: 360 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [previewError, setPreviewError] = useState("");
  const [storageError, setStorageError] = useState("");
  const dirty = !sameLayout(layout, initial);
  if (!dirty && error) setError("");
  const conflict = base.revision !== revision;
  // Follow an incoming configuration when clean. A real edit must keep
  // its original revision until the operator resolves the conflict.
  if (
    conflict &&
    !busy &&
    !history.gesture &&
    (!dirty || sameLayout(layout, base.layout))
  ) {
    setBase({ revision, layout: initial });
    dispatch({ type: "reset", layout: initial });
    setError("");
  }
  const sourceSvg = useRef<SVGSVGElement>(null),
    targetSvg = useRef<SVGSVGElement>(null);
  const gesture = useRef<{
    pointer: number;
    x: number;
    y: number;
    bounds: DOMRect;
    plane: Plane;
    resize: boolean;
    id: string;
  } | null>(null);
  const saved = useRef(false);
  const currentRequest = useRef(request);
  useLayoutEffect(() => {
    currentRequest.current = request;
  });
  const loadFrame = async () => {
    try {
      const result = await currentRequest.current("/api/live/preview", {});
      setFrame(result.image);
      setPreviewError("");
    } catch (error) {
      setPreviewError((error as Error).message);
    }
  };
  useEffect(() => {
    void loadFrame();
  }, []);
  useEffect(() => {
    if (saved.current) return;
    try {
      if (dirty) {
        localStorage.setItem(
          storageKey,
          JSON.stringify({ layout, revision: base.revision }),
        );
      } else {
        localStorage.removeItem(storageKey);
      }
      // oxlint-disable-next-line react/set-state-in-effect -- Report the synchronous external storage write result; this is not state derived from props.
      setStorageError("");
    } catch {
      setStorageError(
        "Draft recovery is unavailable. Keep this window open until you save.",
      );
    }
  }, [layout, base.revision, dirty, storageKey]);
  const edit = (next: VerticalLayout) =>
    dispatch({ type: "edit", layout: next });
  const patch = (change: Partial<Region>) =>
    edit({
      ...layout,
      regions: layout.regions.map((item) =>
        item.id === region.id ? { ...item, ...change } : item,
      ),
    });
  const start = (
    event: PointerEvent<SVGElement>,
    item: Region,
    plane: Plane,
    resize = false,
  ) => {
    if (busy || gesture.current || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.focus();
    const svg = plane === "source" ? sourceSvg.current! : targetSvg.current!;
    svg.setPointerCapture(event.pointerId);
    gesture.current = {
      pointer: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      bounds: svg.getBoundingClientRect(),
      plane,
      resize,
      id: item.id,
    };
    setSelected(item.id);
    dispatch({ type: "begin" });
  };
  const move = (event: PointerEvent<SVGSVGElement>) => {
    const current = gesture.current;
    if (!current || current.pointer !== event.pointerId || !history.gesture)
      return;
    const dx = (event.clientX - current.x) / current.bounds.width,
      dy = (event.clientY - current.y) / current.bounds.height;
    edit({
      ...history.gesture,
      regions: history.gesture.regions.map((item) => {
        if (item.id !== current.id) return item;
        const rect = item[current.plane];
        const changed = current.resize
          ? {
              ...rect,
              width: Math.max(0.02, Math.min(1 - rect.x, rect.width + dx)),
              height: Math.max(0.02, Math.min(1 - rect.y, rect.height + dy)),
            }
          : boundedRect({ ...rect, x: rect.x + dx, y: rect.y + dy });
        return { ...item, [current.plane]: changed };
      }),
    });
  };
  const end = (event: PointerEvent<SVGSVGElement>) => {
    if (gesture.current?.pointer === event.pointerId) {
      gesture.current = null;
      dispatch({ type: "end" });
    }
  };
  const nudge = (
    event: KeyboardEvent<SVGElement>,
    item: Region,
    plane: Plane,
  ) => {
    if (!event.key.startsWith("Arrow") || busy || history.gesture) return;
    event.preventDefault();
    const step = event.shiftKey ? 0.05 : 0.005;
    const rect = item[plane];
    setSelected(item.id);
    edit({
      ...layout,
      regions: layout.regions.map((value) =>
        value.id === item.id
          ? {
              ...value,
              [plane]: boundedRect({
                ...rect,
                x:
                  rect.x +
                  (event.key === "ArrowLeft"
                    ? -step
                    : event.key === "ArrowRight"
                      ? step
                      : 0),
                y:
                  rect.y +
                  (event.key === "ArrowUp"
                    ? -step
                    : event.key === "ArrowDown"
                      ? step
                      : 0),
              }),
            }
          : value,
      ),
    });
  };
  const { width, height } = verticalSizes[layout.size];
  const outline = (item: Region, plane: Plane, w: number, h: number) => {
    const rect = item[plane],
      active = item.id === region.id;
    return (
      <g key={item.id}>
        <rect
          {...stylex.props(styles.outline, active && styles.selectedOutline)}
          x={rect.x * w}
          y={rect.y * h}
          width={rect.width * w}
          height={rect.height * h}
          tabIndex={0}
          // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- SVG crop geometry must remain a rect; keyboard movement is implemented below.
          role="button"
          aria-label={`${item.name} ${plane === "source" ? "crop" : "position"}; arrow keys move`}
          onFocus={() => setSelected(item.id)}
          onPointerDown={(event) => start(event, item, plane)}
          onKeyDown={(event) => nudge(event, item, plane)}
        />
        {active && (
          <rect
            {...stylex.props(styles.handle)}
            x={(rect.x + rect.width) * w - w * 0.025}
            y={(rect.y + rect.height) * h - w * 0.025}
            width={w * 0.025}
            height={w * 0.025}
            onPointerDown={(event) => start(event, item, plane, true)}
          />
        )}
      </g>
    );
  };
  return (
    <Dialog
      title="Portrait-only crop"
      xstyle={styles.dialog}
      onClose={onClose}
      busy={busy}

      onKeyDown={(event) => {
        if (
          !busy &&
          !history.gesture &&
          (event.metaKey || event.ctrlKey) &&
          event.key.toLowerCase() === "z" &&
          !(event.target instanceof HTMLInputElement)
        ) {
          event.preventDefault();
          dispatch({ type: event.shiftKey ? "redo" : "undo" });
        }
      }}
    >
      <div {...stylex.props(styles.scroll)}>
        <Text as="p" tone="muted">
          Rearrange Program for all portrait feeds. Each uses the same regions
          and background, including the portrait half of a paired broadcast.
        </Text>
        <div {...stylex.props(styles.toolbar)}>
          <Field label="Preset" layout="row">
            <Select
              size="small"
              value=""
              disabled={busy}
              onValueChange={(selectedValue) => {
                let regions = defaultVerticalLayout().regions;
                if (selectedValue === "fit")
                  regions = [{ ...regions[0], fit: "contain" }];
                if (selectedValue === "split")
                  regions = [
                    {
                      id: "game",
                      name: "Gameplay",
                      source: { x: 0, y: 0, width: 1, height: 1 },
                      target: { x: 0, y: 0.3, width: 1, height: 0.7 },
                      fit: "contain",
                    },
                    {
                      id: "camera",
                      name: "Camera",
                      source: { x: 0, y: 0, width: 0.25, height: 0.25 },
                      target: { x: 0, y: 0, width: 1, height: 0.3 },
                      fit: "cover",
                    },
                  ];
                edit({ ...layout, regions });
                setSelected(regions[0].id);
              }}
              options={[
                { value: "", label: "Choose a preset", disabled: true },
                { value: "fill", label: "Fill portrait" },
                { value: "fit", label: "Fit program" },
                { value: "split", label: "Gameplay and camera" },
              ]}
            />
          </Field>
          <span {...stylex.props(styles.spacer)} />
          <IconButton
            type="button"
            variant="quiet"
            shortcut="⌘/Ctrl Z"
            label="Undo layout edit"
            disabled={busy || !!history.gesture || !history.past.length}
            onClick={() => dispatch({ type: "undo" })}
          >
            <Undo2 size={14} />
          </IconButton>
          <IconButton
            type="button"
            variant="quiet"
            shortcut="⌘/Ctrl Shift Z"
            label="Redo layout edit"
            disabled={busy || !!history.gesture || !history.future.length}
            onClick={() => dispatch({ type: "redo" })}
          >
            <Redo2 size={14} />
          </IconButton>
        </div>
        <div {...stylex.props(styles.grid)}>
          <div {...stylex.props(styles.previews)}>
            <div>
              <div {...stylex.props(styles.heading)}>
                <span>Crop from Program</span>
                <IconButton
                  type="button"
                  variant="quiet"
                  label="Refresh program preview"
                  onClick={() => void loadFrame()}
                >
                  <RefreshCw size={13} />
                </IconButton>
              </div>
              <svg
                ref={sourceSvg}
                viewBox={`0 0 ${sourceSize.width} ${sourceSize.height}`}
                {...stylex.props(styles.preview)}
                onPointerMove={move}
                onPointerUp={end}
                onPointerCancel={end}
                onLostPointerCapture={end}
              >
                <rect width="100%" height="100%" fill={canvasGuide.empty} />
                {frame && (
                  <image
                    href={frame}
                    width={sourceSize.width}
                    height={sourceSize.height}
                  />
                )}
                {outline(region, "source", sourceSize.width, sourceSize.height)}
              </svg>
              {frame && (
                <img
                  hidden
                  src={frame}
                  alt=""
                  onLoad={(event) =>
                    setSourceSize({
                      width: event.currentTarget.naturalWidth,
                      height: event.currentTarget.naturalHeight,
                    })
                  }
                />
              )}
              <Text as="p" tone="muted" size="small">
                Drag to position the crop. Drag a corner to resize.
              </Text>
              {previewError && (
                <Text as="p" tone="danger">
                  {previewError}
                </Text>
              )}
            </div>
            <div {...stylex.props(styles.output)}>
              <span {...stylex.props(styles.heading)}>Portrait output</span>
              <svg
                ref={targetSvg}
                viewBox={`0 0 ${width} ${height}`}
                {...stylex.props(styles.preview)}
                onPointerMove={move}
                onPointerUp={end}
                onPointerCancel={end}
                onLostPointerCapture={end}
              >
                <PortraitComposition
                  layout={layout}
                  sourceSize={sourceSize}
                  frame={frame}
                />
                {layout.regions.map((item) =>
                  outline(item, "target", width, height),
                )}
              </svg>
            </div>
          </div>
          <div {...stylex.props(styles.properties)}>
            <div {...stylex.props(styles.heading)}>
              <span>Regions</span>
              <IconButton
                type="button"
                variant="quiet"
                label="Add region"
                disabled={busy || layout.regions.length >= 4}
                onClick={() => {
                  const id = crypto.randomUUID();
                  edit({
                    ...layout,
                    regions: [
                      ...layout.regions,
                      {
                        id,
                        name: `Region ${layout.regions.length + 1}`,
                        source: { x: 0, y: 0, width: 1, height: 1 },
                        target: { x: 0.1, y: 0.1, width: 0.8, height: 0.3 },
                        fit: "cover",
                      },
                    ],
                  });
                  setSelected(id);
                }}
              >
                <Plus size={14} />
              </IconButton>
            </div>
            <Listbox
              label="Regions"
              value={region.id}
              onValueChange={setSelected}
              xstyle={styles.regions}
            >
              {[...layout.regions].reverse().map((item) => (
                <ListboxItem
                  key={item.id}
                  value={item.id}
                  label={item.name || "Unnamed region"}
                  xstyle={styles.regionItem}
                />
              ))}
            </Listbox>
            <Field label="Name">
              <Input
                value={region.name}
                maxLength={60}
                disabled={busy}
                onChange={(event) => patch({ name: event.target.value })}
              />
            </Field>
            <div {...stylex.props(styles.actions)}>
              <IconButton
                type="button"
                variant="quiet"
                label="Move region forward"
                disabled={busy || layout.regions.at(-1)?.id === region.id}
                onClick={() => {
                  const regions = [...layout.regions],
                    i = regions.findIndex((item) => item.id === region.id);
                  [regions[i], regions[i + 1]] = [regions[i + 1], regions[i]];
                  edit({ ...layout, regions });
                }}
              >
                <ArrowUp size={13} />
              </IconButton>
              <IconButton
                type="button"
                variant="quiet"
                label="Move region backward"
                disabled={busy || layout.regions[0].id === region.id}
                onClick={() => {
                  const regions = [...layout.regions],
                    i = regions.findIndex((item) => item.id === region.id);
                  [regions[i], regions[i - 1]] = [regions[i - 1], regions[i]];
                  edit({ ...layout, regions });
                }}
              >
                <ArrowDown size={13} />
              </IconButton>
              <span {...stylex.props(styles.spacer)} />
              <IconButton
                type="button"
                variant="quiet"
                label="Remove region"
                disabled={busy || layout.regions.length === 1}
                onClick={() =>
                  edit({
                    ...layout,
                    regions: layout.regions.filter(
                      (item) => item.id !== region.id,
                    ),
                  })
                }
              >
                <Trash2 size={13} />
              </IconButton>
            </div>
            <RectFields
              label="Crop from program"
              rect={region.source}
              disabled={busy}
              change={(source) => patch({ source })}
            />
            <RectFields
              label="Position in portrait"
              rect={region.target}
              disabled={busy}
              change={(target) => patch({ target })}
            />
            <Field label="Fit">
              <Select
                value={region.fit}
                disabled={busy}
                onValueChange={(selectedValue) =>
                  patch({ fit: selectedValue as Region["fit"] })
                }
                options={[
                  { value: "cover", label: "Fill region" },
                  { value: "contain", label: "Fit inside region" },
                ]}
              />
            </Field>
          </div>
        </div>
        <div {...stylex.props(styles.encoding)}>
          <Field label="Resolution">
            <Select
              value={layout.size}
              disabled={busy}
              onValueChange={(selectedValue) =>
                edit({
                  ...layout,
                  size: selectedValue as VerticalLayout["size"],
                })
              }
              options={[
                ...(Object.entries(verticalSizes).map(([size, dimensions]) => ({
                  value: size,
                  label: (
                    <>
                      {dimensions.width} × {dimensions.height}
                    </>
                  ),
                })) ?? []),
              ]}
            />
          </Field>
          <Field label="Frame rate">
            <Select
              value={layout.fps}
              disabled={busy}
              onValueChange={(selectedValue) =>
                edit({ ...layout, fps: Number(selectedValue) as 30 | 60 })
              }
              options={[
                { value: 30, label: "30 fps" },
                { value: 60, label: "60 fps" },
              ]}
            />
          </Field>
          <NumberField
            label="Bitrate"
            layout="stacked"
            unit="Kbps"
            value={layout.bitrate}
            min={1000}
            max={12000}
            step={500}
            disabled={busy}
            change={(bitrate) => edit({ ...layout, bitrate })}
          />
          <Field label="Background">
            <Input
              xstyle={styles.colorPicker}
              type="color"
              value={layout.background}
              disabled={busy}
              onChange={(event) =>
                edit({ ...layout, background: event.target.value })
              }
            />
          </Field>
        </div>
        <Text as="p" tone="muted" size="small">
          These video settings apply to Portrait crop. The portrait canvas
          follows the size and frame rate in Broadcast setup. Save before going
          live.
        </Text>
        <Text as="p" tone="muted" size="small">
          Resolution rejected? Try 360 × 640 and check the platform’s dashboard.
        </Text>
      </div>
      <DialogFooter>
        {(error || storageError) && (
          <OperationError message={error || storageError} />
        )}
        {conflict && !busy && !history.gesture && (
          <div {...stylex.props(styles.conflict)}>
            <p>Broadcast settings changed while this draft was open.</p>
            <Button
              type="button"
              onClick={() => {
                dispatch({ type: "reset", layout: initial });
                setBase({ revision, layout: initial });
                setError("");
              }}
            >
              Load saved layout
            </Button>
            <Button
              type="button"
              onClick={() => setBase({ revision, layout: initial })}
            >
              Keep my edits
            </Button>
          </div>
        )}
        <ActionGroup>
          <SaveStatus state={busy ? "saving" : dirty ? "unsaved" : "saved"} />
          {dirty && layout === recovery?.layout && (
            <Text as="span" tone="muted" size="small">
              Recovered draft
            </Text>
          )}
          <span {...stylex.props(styles.spacer)} />
          <Button type="button" disabled={busy} onClick={onClose}>
            Close
          </Button>
          <Button
            loading={busy}
            type="button"
            variant="primary"
            disabled={busy || !!history.gesture || conflict || !dirty}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                const validated =
                  Schema.decodeUnknownSync(VerticalLayoutSchema)(layout);
                await request("/api/multistream/layout", {
                  revision: base.revision,
                  layout: validated,
                });
                saved.current = true;
                try {
                  localStorage.removeItem(storageKey);
                } catch {
                  /* The saved host layout remains authoritative. */
                }
                onClose();
              } catch (error) {
                setError((error as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            Save layout
          </Button>
        </ActionGroup>
      </DialogFooter>
    </Dialog>
  );
}
function RectFields({
  label,
  rect,
  change,
  disabled,
}: {
  label: string;
  rect: LayoutRect;
  change: (rect: LayoutRect) => void;
  disabled: boolean;
}) {
  return (
    <Fieldset xstyle={styles.rectFields} disabled={disabled}>
      <legend {...stylex.props(styles.legend)}>{label} (%)</legend>
      {(["x", "y", "width", "height"] as const).map((key) => (
        <NumberField
          key={key}
          label={{ x: "X", y: "Y", width: "Width", height: "Height" }[key]}
          name={`${label} ${key}`}
          unit="%"
          min={key === "width" || key === "height" ? 2 : 0}
          max={100}
          step={0.5}
          value={Math.round(rect[key] * 1000) / 10}
          change={(value) =>
            change(boundedRect({ ...rect, [key]: value / 100 }))
          }
        />
      ))}
    </Fieldset>
  );
}

const styles = stylex.create({
  dialog: {
    width: 920,
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
  },
  scroll: { overflowY: "auto", minHeight: 0, paddingBottom: space.lg },
  toolbar: {
    display: "flex",
    alignItems: "center",
    gap: space.sm,
    paddingBottom: space.lg,
  },
  spacer: { flex: 1 },
  grid: {
    display: "grid",
    gridTemplateColumns: {
      default: "minmax(0,1fr) 220px",
      "@media (max-width: 700px)": "minmax(0,1fr)",
    },
    gap: space.xl,
  },
  previews: {
    display: "grid",
    gridTemplateColumns: "minmax(0,1fr) minmax(100px,0.7fr)",
    alignItems: "start",
    gap: space.lg,
  },
  heading: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    minHeight: 28,
    fontSize: type.label,
    color: colors["--muted"],
  },
  preview: {
    display: "block",
    width: "100%",
    touchAction: "none",
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors["--line"],
    borderRadius: shape.control,
  },
  output: { maxWidth: { default: null, "@media (max-width: 700px)": 160 } },
  outline: {
    stroke: {
      default: canvasGuide.outline,
      ":focus-visible": canvasGuide.edge,
    },
    strokeWidth: { default: 1, ":focus-visible": 3 },
    vectorEffect: "non-scaling-stroke",
    fill: "transparent",
    cursor: "move",
    outline: "none",
  },
  selectedOutline: { stroke: canvasGuide.selected, strokeWidth: 2 },
  handle: {
    fill: canvasGuide.selected,
    stroke: canvasGuide.edge,
    strokeWidth: 1,
    vectorEffect: "non-scaling-stroke",
    cursor: "nwse-resize",
  },
  properties: {
    minWidth: 0,
    display: "flex",
    flexDirection: "column",
    gap: space.md,
    borderLeftWidth: { default: 1, "@media (max-width: 700px)": 0 },
    borderLeftStyle: "solid",
    borderLeftColor: colors["--line"],
    paddingLeft: { default: space.xl, "@media (max-width: 700px)": 0 },
  },
  regions: { display: "grid", gap: 2 },
  regionItem: { minHeight: 28, paddingBlock: space.xs },
  actions: { display: "flex", gap: space.xs },
  rectFields: {
    borderWidth: 0,
    paddingBlock: space.md,
    paddingInline: 0,
    marginBlock: 0,
    marginInline: 0,
    minWidth: 0,
    display: "grid",
    gridTemplateColumns: "repeat(2,minmax(0,1fr))",
    gap: space.sm,
  },
  legend: {
    paddingBlock: 0,
    paddingInline: 0,
    fontSize: type.label,
    color: colors["--muted"],
  },
  encoding: {
    display: "grid",
    gridTemplateColumns: {
      default: "1.3fr 1fr 1fr 0.7fr",
      "@media (max-width: 700px)": "repeat(2,minmax(0,1fr))",
    },
    gap: space.md,
    marginTop: space.xl,
    paddingTop: space.lg,
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors["--line"],
  },
  colorPicker: { height: controls.height, paddingBlock: 2, paddingInline: 2 },
  conflict: { fontSize: type.body, marginBottom: space.md },
});
