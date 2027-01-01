import * as stylex from "@stylexjs/stylex";
import { accessibility } from "../ui/accessibility.stylex";
import { Button } from "../ui/Button";
import { canvasGuide, colors, shape } from "../ui/tokens.stylex";
import {
  budgetChatLayers,
  overlayCanvasBackground,
  chatAnimationBudget,
  type PluginData,
  type MetricsSnapshot,
  type Overlay,
  type OverlayLayer,
  type Activity,
  type AlertPlayback,
  type ChatMessage,
  type ExternalChatRow,
  selectionLayers,
  selectionBounds,
  layerVisible,
  layerLocked,
  layerLimits,
} from "@stream3/contracts";
import {
  snapBox,
  snapResize,
  resizeBox,
  type Guide,
  type Box,
} from "@stream3/design/geometry";

import { createFrameUpdate } from "./frame-update";
import { useDesignFonts } from "../rendering/useDesignFonts";
import { LayerContent } from "../rendering/LayerContent";
import type { DraftAlertPlayback } from "../alerts/draft-alert";
import { geometryStyles, layerStyles } from "../rendering/geometry.stylex";
import { useState, useEffect, useRef, useMemo, type ReactNode } from "react";
import { menuTarget, type CanvasMenuTarget } from "./edit-commands";
import type { Backdrop } from "./canvas-view";
import { backdropStyles } from "./canvas-backdrop.styles";
export function OverlayCanvas({
  overlay,
  selected,
  selection,
  onSelect,
  onContextMenu,
  onMove,
  onChange,
  onTransform,
  onGestureStart,
  onGestureEnd,
  snapping = true,
  grid = false,
  playing = false,
  replay = 0,
  previewLayer,
  previewEvent,
  draftTest,
  alertPlayback,
  metrics,
  pluginData,
  editing: requestedEditing = false,
  controlledPlayback = false,
  backdrop,
  workspaceScale = 1,
  presentation = "preview",
  externalChat,
  chatMessages = [],
  chatConnected = true,
  chatPreviewMessages,
  chatPreviewConnected = false,
  assetOrigin = "",
  renderObsSource,
  onFrameSource,
  framingSourceId,
}: {
  overlay: Overlay;
  selected?: string;
  selection?: readonly string[];
  onSelect?: (
    id: string,
    additive?: boolean,
    individual?: boolean,
    preserve?: boolean,
  ) => void;
  onContextMenu?: (target: CanvasMenuTarget) => void;
  onMove?: (id: string, x: number, y: number) => void;
  onChange?: (id: string, box: Box) => void;
  onTransform?: (ids: readonly string[], box: Box, source: Overlay) => void;
  onGestureStart?: () => void;
  onGestureEnd?: () => void;
  snapping?: boolean;
  grid?: boolean;
  playing?: boolean;
  replay?: number;
  previewLayer?: string;
  previewEvent?: { layerId: string; event: Activity };
  draftTest?: DraftAlertPlayback;
  alertPlayback?: AlertPlayback;
  metrics?: MetricsSnapshot;
  pluginData?: Record<string, PluginData>;
  editing?: boolean;
  controlledPlayback?: boolean;
  backdrop?: Backdrop;
  workspaceScale?: number;
  presentation?: "preview" | "workspace" | "broadcast";
  externalChat?: readonly ExternalChatRow[];
  chatMessages?: ChatMessage[];
  chatConnected?: boolean;
  chatPreviewMessages?: ChatMessage[];
  chatPreviewConnected?: boolean;
  assetOrigin?: string;
  renderObsSource?: (layer: OverlayLayer) => ReactNode;
  onFrameSource?: (id: string) => void;
  framingSourceId?: string;
}) {
  const editing = requestedEditing && presentation !== "broadcast";
  const test =
    editing && playing && draftTest?.draft === overlay ? draftTest : undefined;
  const visible = (layer: OverlayLayer) =>
    layerVisible(overlay, layer) &&
    (!test || layer.kind !== "alert" || test.layerIds.has(layer.id));
  useDesignFonts(overlay, assetOrigin);
  const renderLayers = useMemo(() => budgetChatLayers(overlay), [overlay]);
  const background = overlayCanvasBackground(overlay);
  const animationBudget = Math.floor(
    chatAnimationBudget /
      Math.max(
        1,
        renderLayers.filter(
          (layer) => layer.kind === "chat" && layerVisible(overlay, layer),
        ).length,
      ),
  );
  const ref = useRef<HTMLDivElement>(null);
  const [previewScale, setPreviewScale] = useState(1);
  const size = presentation === "workspace" ? workspaceScale : previewScale;
  const drag = useRef<{
    id: string;
    ids: readonly string[];
    source: Overlay;
    box: Box;
    corner?: string;
    px: number;
    py: number;
  } | null>(null);
  const [guides, setGuides] = useState<Guide[]>([]);
  const selectionIds = selection ?? (selected ? [selected] : []);
  const selectedLayers = selectionLayers(overlay, selectionIds);
  const selectedLayerIds = new Set(selectedLayers.map((l) => l.id));
  const bounds = selectionBounds(selectedLayers);
  const lockedSelection = selectedLayers.some((l) => layerLocked(overlay, l));
  const framingSelection =
    !lockedSelection &&
    selectedLayers.some((layer) => layer.id === framingSourceId);
  const group =
    selectionIds.length === 1
      ? overlay.groups?.find((g) => g.id === selectionIds[0])
      : undefined;
  const [movement] = useState(() => createFrameUpdate());
  useEffect(() => () => movement.cancel(), [movement]);
  const finish = () => {
    movement.flush();
    if (drag.current) onGestureEnd?.();
    drag.current = null;
    setGuides([]);
  };
  const openMenu = (target: EventTarget, clientX: number, clientY: number) => {
    if (!onContextMenu || !ref.current) return;
    const layer =
      target instanceof Element
        ? target.closest<HTMLElement>("[data-layer-id]")
        : null;
    const bounds = ref.current.getBoundingClientRect();
    const anchor = layer?.hasAttribute("tabindex") ? layer : ref.current;
    anchor.focus({ preventScroll: true });
    onContextMenu(
      menuTarget(
        layer?.dataset.layerId ?? "",
        { clientX, clientY },
        bounds,
        size,
      ),
    );
  };
  useEffect(() => {
    const el = ref.current;
    if (!el || presentation === "workspace") return;
    const obs = new ResizeObserver(() => {
      if (el.clientWidth) setPreviewScale(el.clientWidth / overlay.width);
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, [presentation, overlay.width]);

  return (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- Canvas context-menu handling is enabled only in the editor; the conditional role and keyboard handler match that mode.
    <div
      ref={ref}
      {...stylex.props(
        styles.viewport,
        editing && styles.editing,
        presentation !== "broadcast" && backdrop && backdropStyles[backdrop],
        presentation === "broadcast" && styles.broadcast,
      )}
      tabIndex={onContextMenu ? 0 : undefined}
      role={onContextMenu ? "region" : undefined}
      aria-label={onContextMenu ? "Overlay canvas" : undefined}
      onContextMenu={(event) => {
        if (!onContextMenu) return;
        event.preventDefault();
        openMenu(event.target, event.clientX, event.clientY);
      }}
      onKeyDown={(event) => {
        if (
          !onContextMenu ||
          !(
            event.key === "ContextMenu" ||
            (event.shiftKey && event.key === "F10")
          )
        )
          return;
        event.preventDefault();
        event.stopPropagation();
        const bounds = (event.target as HTMLElement).getBoundingClientRect();
        // Keyboard menus belong in the visible portion of a scrolled scene.
        const clip =
          event.currentTarget
            .closest("[data-canvas-viewport]")
            ?.getBoundingClientRect() ?? bounds;
        openMenu(
          event.target,
          (Math.max(bounds.left, clip.left) +
            Math.min(bounds.right, clip.right)) /
            2,
          (Math.max(bounds.top, clip.top) +
            Math.min(bounds.bottom, clip.bottom)) /
            2,
        );
      }}
      onPointerMove={(e) => {
        if (!drag.current) return;
        const point = {
          x: e.clientX,
          y: e.clientY,
          shift: e.shiftKey,
          alt: e.altKey,
        };
        movement.schedule(() => {
          const d = drag.current;
          if (!d) return;
          const dx = (point.x - d.px) / size,
            dy = (point.y - d.py) / size;
          let box: Box;
          if (d.corner) {
            box = resizeBox(d.box, d.corner, dx, dy, point.shift);
            const snap =
              snapping && !point.alt && !point.shift
                ? snapResize(
                    box,
                    d.source,
                    selectionLayers(d.source, d.ids).map((l) => l.id),
                    d.corner,
                    6 / size,
                    grid ? 20 : 0,
                  )
                : { box, guides: [] };
            box = snap.box;
            setGuides(snap.guides);
          } else {
            box = {
              ...d.box,
              x: Math.round(d.box.x + dx),
              y: Math.round(d.box.y + dy),
            };
            const snap =
              snapping && !point.alt
                ? snapBox(
                    box,
                    d.source,
                    selectionLayers(d.source, d.ids).map((l) => l.id),
                    6 / size,
                    grid ? 20 : 0,
                  )
                : { box, guides: [] };
            box = snap.box;
            setGuides(snap.guides);
          }
          box.x = Math.max(
            layerLimits.x.min,
            Math.min(layerLimits.x.max, box.x),
          );
          box.y = Math.max(
            layerLimits.y.min,
            Math.min(layerLimits.y.max, box.y),
          );
          if (onTransform) onTransform(d.ids, box, d.source);
          else if (onChange) onChange(d.id, box);
          else onMove?.(d.id, box.x, box.y);
        });
      }}
      onPointerUp={finish}
      onPointerCancel={finish}
      onLostPointerCapture={finish}
      onPointerDown={(event) => {
        if (editing && event.button === 0) onSelect?.("");
      }}
    >
      <div
        {...stylex.props(
          styles.surface,
          styles.scale(size),
          editing && styles.surfaceRadius(6 / size),
          styles.background(background),
        )}
      >
        {renderLayers.filter(visible).map((l) => {
          const layerPlaying = test
            ? test.layerIds.has(l.id)
            : playing &&
              (!previewLayer ||
                previewLayer === l.id ||
                previewLayer === l.groupId);
          const previewChat =
            presentation !== "broadcast" &&
            controlledPlayback &&
            layerPlaying &&
            !!chatPreviewMessages;
          return (
            // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- Broadcast layers are inert; editing enables the conditional button role and matching keyboard selection.
            <div
              key={l.id}
              data-layer-id={l.id}
              role={editing ? "button" : undefined}
              tabIndex={editing ? 0 : undefined}
              aria-pressed={editing ? selectedLayerIds.has(l.id) : undefined}
              onKeyDown={(e) => {
                if (editing && (e.key === "Enter" || e.key === " ")) {
                  e.preventDefault();
                  onSelect?.(l.id, e.shiftKey, e.altKey || e.shiftKey);
                }
              }}
              onDoubleClick={(event) => {
                if (
                  editing &&
                  l.kind === "obs-source" &&
                  !layerLocked(overlay, l)
                ) {
                  event.stopPropagation();
                  onFrameSource?.(l.id);
                }
              }}
              onPointerDown={(e) => {
                if (!editing || e.button !== 0) return;
                e.stopPropagation();
                const preserve =
                  selectedLayerIds.has(l.id) && !e.shiftKey && !e.altKey;
                onSelect?.(l.id, e.shiftKey, e.altKey || e.shiftKey, preserve);
                if (e.shiftKey || layerLocked(overlay, l)) return;
                const ids = preserve
                  ? selectionIds
                  : [e.altKey ? l.id : (l.groupId ?? l.id)];
                const members = selectionLayers(overlay, ids);
                const box = selectionBounds(members);
                if (!box || members.some((item) => layerLocked(overlay, item)))
                  return;
                onGestureStart?.();
                drag.current = {
                  id: l.id,
                  ids,
                  source: overlay,
                  box,
                  px: e.clientX,
                  py: e.clientY,
                };
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              {...stylex.props(
                geometryStyles.layer,
                layerStyles[l.kind],
                geometryStyles.box(l.x, l.y, l.width, l.height),
                presentation === "broadcast" && geometryStyles.passive,
              )}
            >
              <LayerContent
                animationBudget={animationBudget}
                l={l}
                {...(presentation === "broadcast"
                  ? {
                      mode: "broadcast" as const,
                      playback: l.kind === "alert" ? alertPlayback : undefined,
                    }
                  : {
                      mode: "studio" as const,
                      canEdit: editing,
                      playing: layerPlaying,
                      replay,
                      previewEvent:
                        test && l.kind === "alert"
                          ? test.event
                          : previewEvent?.layerId === l.id
                            ? previewEvent.event
                            : undefined,
                      obsSourceContent:
                        editing && l.kind === "obs-source"
                          ? renderObsSource?.(l)
                          : undefined,
                    })}
                pluginData={pluginData?.[l.id]}
                overlayId={overlay.id}
                metrics={
                  l.binding ||
                  l.text.includes("{{") ||
                  (test && l.kind === "alert")
                    ? metrics
                    : undefined
                }
                externalChat={l.kind === "chat" ? externalChat : undefined}
                chatMessages={
                  l.kind === "chat"
                    ? previewChat
                      ? chatPreviewMessages
                      : chatMessages
                    : undefined
                }
                chatConnected={
                  l.kind === "chat"
                    ? previewChat
                      ? chatPreviewConnected
                      : chatConnected
                    : undefined
                }
                assetOrigin={assetOrigin}
                locked={layerLocked(overlay, l)}
              />
              {editing && (
                <span {...stylex.props(accessibility.visuallyHidden)}>
                  Select {l.name}
                </span>
              )}
            </div>
          );
        })}
        {guides.map((g) => (
          <div
            key={g.axis}
            aria-hidden="true"
            {...stylex.props(
              styles.guide,
              g.axis === "x" ? styles.guideX(g.value) : styles.guideY(g.value),
            )}
          />
        ))}
      </div>
      {editing && (
        <div {...stylex.props(styles.selectionSurface, styles.scale(size))}>
          {editing &&
            selectedLayers.length > 1 &&
            selectedLayers
              .filter(visible)
              .map((l) => (
                <div
                  key={l.id}
                  data-selection-member=""
                  aria-hidden="true"
                  {...stylex.props(
                    styles.member,
                    geometryStyles.box(l.x, l.y, l.width, l.height),
                    styles.outline(1 / size),
                  )}
                />
              ))}
          {editing && bounds && selectedLayers.some(visible) && (
            <div
              data-layer-id={selectionIds[0]}
              role={lockedSelection ? undefined : "group"}
              aria-label={lockedSelection ? undefined : "Selection controls"}
              data-selection-bounds=""
              data-locked={lockedSelection || undefined}
              {...stylex.props(
                styles.selection,
                lockedSelection && styles.locked,
                framingSelection && styles.framing,
                geometryStyles.box(
                  bounds.x,
                  bounds.y,
                  bounds.width,
                  bounds.height,
                ),
              )}
            >
              {!lockedSelection &&
                (["tl", "t", "tr", "r", "br", "b", "bl", "l"] as const).map(
                  (corner) => (
                    <Button
                      type="button"
                      key={corner}
                      xstyle={[
                        styles.handle,
                        styles.handleSize(size),
                        handleStyles[corner],
                      ]}
                      data-resize-handle={corner}
                      aria-label={`Resize ${handleNames[corner]}`}
                      title={`Resize ${handleNames[corner]}; arrow keys adjust size`}
                      onKeyDown={(event) => {
                        const delta = {
                          ArrowLeft: [-1, 0],
                          ArrowRight: [1, 0],
                          ArrowUp: [0, -1],
                          ArrowDown: [0, 1],
                        }[event.key];
                        if (!delta) return;
                        event.preventDefault();
                        event.stopPropagation();
                        const box = resizeBox(
                          bounds,
                          corner,
                          delta[0],
                          delta[1],
                          event.shiftKey,
                        );
                        onGestureStart?.();
                        if (onTransform)
                          onTransform(selectionIds, box, overlay);
                        else onChange?.(selectedLayers[0].id, box);
                        onGestureEnd?.();
                      }}
                      onPointerDown={(e) => {
                        if (e.button !== 0) return;
                        e.stopPropagation();
                        onGestureStart?.();
                        drag.current = {
                          id: selectedLayers[0].id,
                          ids: selectionIds,
                          source: overlay,
                          box: bounds,
                          corner,
                          px: e.clientX,
                          py: e.clientY,
                        };
                        e.currentTarget.setPointerCapture(e.pointerId);
                      }}
                    />
                  ),
                )}
              <small
                title={
                  framingSelection
                    ? "Drag to pan, scroll to zoom, Esc to finish"
                    : undefined
                }
                {...stylex.props(
                  styles.tag,
                  presentation === "workspace" && styles.tagScale(size),
                  framingSelection && styles.framingTag,
                )}
              >
                {group?.name ??
                  (selectedLayers.length > 1
                    ? `${selectedLayers.length} layers`
                    : selectedLayers[0].name)}
                {framingSelection && " (Framing)"}
              </small>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
const styles = stylex.create({
  viewport: {
    isolation: "isolate",
    width: "100%",
    position: "relative",
    overflow: "hidden",
    backgroundColor: colors["--input"],
    borderRadius: shape.control,
    aspectRatio: "16 / 9",
  },
  editing: { overflow: "visible" },
  broadcast: {
    backgroundColor: "transparent",
    borderRadius: 0,
    aspectRatio: "auto",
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
  surfaceRadius: (borderRadius: number) => ({ borderRadius }),
  background: (backgroundColor: string) => ({ backgroundColor }),
  guide: {
    position: "absolute",
    backgroundColor: canvasGuide.snap,
    pointerEvents: "none",
    zIndex: 10000,
  },
  guideX: (left: number) => ({ left, top: 0, bottom: 0, width: 2 }),
  guideY: (top: number) => ({ top, left: 0, right: 0, height: 2 }),
  selectionSurface: {
    position: "absolute",
    left: 0,
    top: 0,
    width: 1920,
    height: 1080,
    transformOrigin: "top left",
    pointerEvents: "none",
    zIndex: 1,
  },
  member: {
    position: "absolute",
    outline: `1px solid color-mix(in srgb, ${canvasGuide.selected} 50%, transparent)`,
    pointerEvents: "none",
  },
  outline: (outlineWidth: number) => ({ outlineWidth }),
  selection: {
    position: "absolute",
    color: canvasGuide.selected,
    outline: "2px solid currentColor",
    outlineOffset: -1,
    pointerEvents: "none",
  },
  framing: { color: colors["--danger"] },
  framingTag: { backgroundColor: colors["--danger"] },
  locked: { color: canvasGuide.outline, outlineStyle: "dashed" },
  handle: {
    position: "absolute",
    backgroundColor: {
      default: "transparent",
      ":hover:not(:disabled)": "transparent",
    },
    color: "inherit",
    paddingBlock: 0,
    paddingInline: 0,
    minWidth: 0,
    minHeight: 0,
    maxWidth: "none",
    borderWidth: 0,
    borderRadius: 0,
    pointerEvents: "auto",
    touchAction: "none",
    "::after": {
      content: "",
      backgroundColor: "currentColor",
      position: "absolute",
      left: "50%",
      top: "50%",
      transform: "translate(-50%, -50%)",
    },
  },
  handleSize: (scale: number) => ({
    width: 26 / scale,
    height: 26 / scale,
    "::after": { width: 7 / scale, height: 7 / scale },
  }),
  tag: {
    position: "absolute",
    left: -7,
    top: -42,
    backgroundColor: canvasGuide.selected,
    color: canvasGuide.empty,
    paddingBlock: 5,
    paddingInline: 10,
    fontSize: 18,
    borderRadius: 3,
  },
  tagScale: (scale: number) => ({
    left: 0,
    top: 0,
    transformOrigin: "top left",
    transform: `scale(${0.6 / scale}) translateY(-125%)`,
    width: "max-content",
    maxWidth: 340,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  }),
});

const handleStyles = stylex.create({
  tl: {
    left: 0,
    top: 0,
    transform: "translate(-50%, -50%)",
    cursor: "nwse-resize",
  },
  tr: {
    right: 0,
    top: 0,
    transform: "translate(50%, -50%)",
    cursor: "nesw-resize",
  },
  bl: {
    left: 0,
    bottom: 0,
    transform: "translate(-50%, 50%)",
    cursor: "nesw-resize",
  },
  br: {
    right: 0,
    bottom: 0,
    transform: "translate(50%, 50%)",
    cursor: "nwse-resize",
  },
  t: {
    left: "50%",
    top: 0,
    transform: "translate(-50%, -50%)",
    cursor: "ns-resize",
  },
  b: {
    left: "50%",
    bottom: 0,
    transform: "translate(-50%, 50%)",
    cursor: "ns-resize",
  },
  l: {
    left: 0,
    top: "50%",
    transform: "translate(-50%, -50%)",
    cursor: "ew-resize",
  },
  r: {
    right: 0,
    top: "50%",
    transform: "translate(50%, -50%)",
    cursor: "ew-resize",
  },
});

const handleNames = {
  tl: "top left",
  t: "top",
  tr: "top right",
  r: "right",
  br: "bottom right",
  b: "bottom",
  bl: "bottom left",
  l: "left",
};
