import * as stylex from "@stylexjs/stylex";
import { Play, RotateCcw, Square } from "lucide-react";
import { useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import type { Stream3Client } from "@stream3/client";
import {
  validateDecodedLayer,
  type AccountConnection,
  type Asset,
  type LayerPatch,
  type Overlay,
  type OverlayLayer,
  type PluginData,
} from "@stream3/contracts";
import type { DraftAlertPlayback } from "../alerts/draft-alert";
import type { useHostState } from "../state/useHostState";
import { Button } from "../ui/Button";
import {
  ConfirmDialog,
  Dialog,
  DialogFooter,
  dialogLayout,
} from "../ui/Dialog";
import { SegmentedControl } from "../ui/SegmentedControl";
import { Text } from "../ui/Text";
import { colors, shape, space } from "../ui/tokens.stylex";
import { BackdropToggle } from "./CanvasViewport";
import { useLayerPropertyData } from "./ConnectedLayerProperties";
import { hasTwitch, LayerPreviewCanvas } from "./LayerPreviewCanvas";
import { LayerProperties } from "./LayerProperties";
import type { Backdrop } from "./canvas-view";
import { draftReducer, emptyDraft, sameDesign } from "./draft-state";
import { layerEdit, patchEditorLayer } from "./edit-commands";
import { previewFields } from "./field-input";
import { reorderOverlayItems } from "./group-actions";
import type { SourceSize } from "./obs-source-preview";

type Props = {
  opening: Overlay;
  original: OverlayLayer;
  client?: Stream3Client;
  runtime?: ReturnType<typeof useHostState>["runtime"];
  pluginData?: PluginData;
  accounts?: AccountConnection[];
  assets?: readonly Asset[];
  unavailable?: string;
  onApply: (overlay: Overlay) => void;
  onClose: () => void;
};

function canPlay(layer: OverlayLayer) {
  return (
    layer.kind !== "obs-source" &&
    (layer.kind === "alert" || layer.animation !== "none" || hasTwitch(layer))
  );
}

/** Only Apply may move the preview's local edits into the workspace history. */
export function LayerPreviewDialog({
  opening,
  original,
  client,
  runtime = null,
  pluginData,
  accounts,
  assets,
  unavailable,
  onApply,
  onClose,
}: Props) {
  const [state, dispatch] = useReducer(draftReducer, opening, (base) =>
    draftReducer(emptyDraft("", base, 0), { type: "begin" }),
  );
  const overlay = useMemo(
    () => previewFields(state.draft ?? opening, state.fields),
    [state.draft, state.fields, opening],
  );
  const layer = overlay.layers.find((item) => item.id === original.id)!;
  const { metrics, obs } = useLayerPropertyData(runtime, layer, original);
  const [view, setView] = useState<"focus" | "compare">("focus");
  const [backdrop, setBackdrop] = useState<Backdrop>("dark");
  const [sourceSize, setSourceSize] = useState<SourceSize>();
  const [confirm, setConfirm] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [error, setError] = useState("");
  const [cssProblem, setCssProblem] = useState("");
  const [playback, setPlayback] = useState<{
    replay: number;
    test?: DraftAlertPlayback;
  }>();
  const inspector = useRef<HTMLDivElement>(null);
  const target = useRef<{
    onApply: Props["onApply"];
    unavailable?: string;
  } | null>(null);
  useLayoutEffect(() => {
    target.current = { onApply, unavailable };
    return () => {
      target.current = null;
    };
  });
  const changed = useMemo(
    () => !sameDesign(opening, overlay),
    [opening, overlay],
  );
  const input = state.fields[0];
  const problem = unavailable || cssProblem || input?.diagnostic;
  const play = (test?: DraftAlertPlayback) =>
    setPlayback((last) => ({ replay: (last?.replay ?? 0) + 1, test }));
  const commit = (next: Overlay) => {
    setError("");
    setPlayback(undefined);
    dispatch({ type: "edit", overlay: next });
  };
  const edit = (patch: LayerPatch) => {
    const command = layerEdit(layer, patch);
    if (
      original.kind === "obs-source" &&
      command.kind === "obs-source" &&
      command.patch.obsSource?.inputUuid === original.obsSource.inputUuid
    ) {
      command.patch = {
        ...command.patch,
        obsSource: {
          ...command.patch.obsSource,
          createdPlacement: original.obsSource.createdPlacement,
        },
      };
    }
    const result = patchEditorLayer(overlay, command);
    if (result.type === "rejected") setError(result.reason);
    else commit(result.overlay);
  };
  const invalidField = () =>
    inspector.current?.querySelector<HTMLElement>(
      'input[aria-invalid="true"], [data-unfinished-threshold]',
    );
  const close = () => {
    if (changed || cssProblem || input?.diagnostic || invalidField())
      setConfirm(true);
    else onClose();
  };
  async function apply() {
    if (!changed || problem || claiming) return;
    const invalid = invalidField();
    if (invalid) {
      setError("Finish the highlighted field before applying.");
      invalid.focus();
      invalid.scrollIntoView({ block: "nearest" });
      return;
    }
    try {
      validateDecodedLayer(layer);
      let next = overlay;
      // Claiming an OBS library placement can write an ownership marker.
      // Keep selecting and previewing existing inputs read-only until Apply.
      if (
        layer.kind === "obs-source" &&
        original.kind === "obs-source" &&
        layer.obsSource.inputUuid &&
        layer.obsSource.inputUuid !== original.obsSource.inputUuid
      ) {
        if (!client || !obs?.connected)
          throw new Error(
            "Retry the production engine to apply the selected source.",
          );
        setClaiming(true);
        const source = await client.request("/api/obs/source-claim", {
          overlayId: overlay.id,
          layerId: layer.id,
          inputUuid: layer.obsSource.inputUuid,
        });
        const result = patchEditorLayer(
          overlay,
          layerEdit(layer, {
            obsSource: { ...layer.obsSource, ...source },
          }),
        );
        if (result.type === "rejected") throw new Error(result.reason);
        next = result.overlay;
      }
      if (target.current && !target.current.unavailable)
        target.current.onApply(next);
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Could not apply changes.",
      );
    } finally {
      setClaiming(false);
    }
  }
  return (
    <Dialog
      title="Layer preview"
      onClose={close}
      busy={claiming}
      xstyle={[dialogLayout.column, dialogLayout.compact, styles.dialog]}
    >
      <div {...stylex.props(styles.body)}>
        <div {...stylex.props(styles.preview)}>
          <div {...stylex.props(styles.toolbar)}>
            <SegmentedControl
              label="Preview mode"
              value={view}
              options={[
                { value: "focus", label: "Focus" },
                { value: "compare", label: "Before / After" },
              ]}
              onValueChange={(next) => {
                setView(next);
                if (playback && next === "compare") play(playback.test);
              }}
            />
            {(canPlay(layer) ||
              (view === "compare" && canPlay(original)) ||
              playback) && (
              <div {...stylex.props(styles.actions)}>
                <Button
                  type="button"
                  size="small"
                  variant="quiet"
                  onClick={() => (playback ? setPlayback(undefined) : play())}
                >
                  {playback ? <Square size={13} /> : <Play size={13} />}
                  {playback ? "Stop" : "Play"}
                </Button>
                {playback && (
                  <Button
                    type="button"
                    size="icon"
                    variant="quiet"
                    title="Replay"
                    onClick={() => play(playback.test)}
                  >
                    <RotateCcw size={13} />
                  </Button>
                )}
              </div>
            )}
            <div {...stylex.props(styles.backdrop)}>
              <BackdropToggle value={backdrop} onChange={setBackdrop} />
            </div>
          </div>
          <LayerPreviewCanvas
            overlay={overlay}
            original={original}
            layer={layer}
            compare={view === "compare"}
            backdrop={backdrop}
            metrics={metrics}
            client={client}
            obsConnected={obs?.connected}
            onSourceSize={setSourceSize}
            assetOrigin={client?.session.url.replace(/\/$/, "")}
            pluginData={pluginData}
            playing={!!playback}
            replay={playback?.replay ?? 0}
            test={playback?.test}
          />
        </div>
        <div ref={inspector} {...stylex.props(styles.inspector)}>
          <LayerProperties
            layer={layer}
            overlay={overlay}
            metrics={metrics}
            obs={obs}
            sourceSize={sourceSize}
            client={layer.kind === "obs-source" ? undefined : client}
            accounts={accounts}
            assets={assets}
            disabled={claiming}
            fields={{
              input,
              change: (path, raw) => {
                setError("");
                setPlayback(undefined);
                dispatch({ type: "field", layerId: original.id, path, raw });
              },
              finish: () => dispatch({ type: "finish-fields" }),
              discard: () =>
                dispatch({ type: "discard-field", layerId: original.id }),
            }}
            edit={edit}
            previewCss={{ change: edit, problem: setCssProblem }}
            onTestAlert={(test) => play({ ...test, draft: overlay })}
            reorder={(direction) =>
              commit(reorderOverlayItems(overlay, [layer.id], direction))
            }
          />
        </div>
      </div>
      <DialogFooter>
        <div {...stylex.props(styles.footer)}>
          {problem || error ? (
            <Text
              size="small"
              role="alert"
              tone="danger"
              xstyle={styles.status}
            >
              {problem || error}
            </Text>
          ) : (
            <Text size="small" as="output" tone="muted" xstyle={styles.status}>
              {changed ? "Changes apply to the draft only." : "No changes"}
            </Text>
          )}
          <Button size="small" disabled={claiming} onClick={onClose}>
            Discard
          </Button>
          <Button
            size="small"
            variant="primary"
            disabled={!changed || !!problem || claiming}
            loading={claiming}
            onClick={() => void apply()}
          >
            Apply
          </Button>
        </div>
      </DialogFooter>
      {confirm && (
        <ConfirmDialog
          title="Discard changes?"
          description="Your draft will stay as it was when you opened the preview."
          confirmLabel="Discard"
          onClose={() => setConfirm(false)}
          onConfirm={onClose}
        />
      )}
    </Dialog>
  );
}

const styles = stylex.create({
  dialog: {
    width: "min(1200px, 96vw)",
    height: "min(840px, 94dvh)",
    zIndex: 100,
  },
  body: {
    display: "grid",
    flex: 1,
    minWidth: 0,
    minHeight: 0,
    gridTemplateColumns: {
      default: "minmax(0, 1fr) 316px",
      "@media (max-width: 740px)": "minmax(0, 1fr)",
    },
    gridTemplateRows: {
      default: "minmax(0, 1fr)",
      "@media (max-width: 740px)": "minmax(0, 1fr) minmax(0, 1fr)",
    },
  },
  preview: {
    minWidth: 0,
    minHeight: 0,
    display: "flex",
    flexDirection: "column",
    backgroundColor: colors["--input"],
    overflow: "hidden",
    borderRadius: shape.control,
  },
  toolbar: {
    display: "flex",
    alignItems: "center",
    gap: space.md,
    flexWrap: "wrap",
    paddingBlock: space.md,
    paddingInline: space.md,
  },
  actions: { display: "flex", alignItems: "center", gap: space.xs },
  backdrop: { marginInlineStart: "auto" },
  inspector: {
    minWidth: 0,
    minHeight: 0,
    overflowY: "auto",
    overscrollBehavior: "contain",
    scrollbarWidth: "thin",
    paddingInline: space.lg,
    paddingBlock: space.md,
  },
  footer: { display: "flex", alignItems: "center", gap: space.md },
  status: {
    minWidth: 0,
    marginInlineEnd: "auto",
    overflowWrap: "anywhere",
    maxHeight: 72,
    overflowY: "auto",
  },
});
