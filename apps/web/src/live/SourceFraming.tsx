import { useEffect, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import {
  sourceRectLimit,
  validSourceRect,
  type ApiInput,
  type SourceGeometry,
  type SourceRect,
} from "@stream3/contracts";
import { ActionGroup } from "../ui/ActionGroup";
import { Button } from "../ui/Button";
import { CheckboxField } from "../ui/Checkbox";
import { Dialog, DialogFooter, dialogLayout } from "../ui/Dialog";
import { NumberField } from "../ui/NumberField";
import { Text } from "../ui/Text";
import { colors, space, type } from "../ui/tokens.stylex";
import type { SceneControls } from "./SceneManagement";
import { SourceCanvas } from "./SourceCanvas";
import { centerSource, editSourceRect, type Aspect } from "./source-framing";

type Identity = ApiInput<"/api/obs/source-geometry">;
type Target = {
  controls: SceneControls;
  identity: Identity;
  title: string;
  current: boolean;
  enabled: boolean;
  onClose: () => void;
  applied: () => void;
};
type Draft = { base: SourceGeometry; rect: SourceRect; aspect: Aspect };
const fields = [
  ["x", "X"],
  ["y", "Y"],
  ["width", "Width"],
  ["height", "Height"],
] as const;

export function SourceFraming({
  controls,
  identity,
  title,
  current,
  enabled,
  onClose,
  applied,
}: Target) {
  const { client, connected, working, change } = controls;
  const { inputUuid, sceneUuid, sceneItemId } = identity;
  const [attempt, setAttempt] = useState(0);
  const [draft, setDraft] = useState<Draft>();
  const [error, setError] = useState("");
  const [still, setStill] = useState<string>();
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        const base = await client.request(
          "/api/obs/source-geometry",
          { inputUuid, sceneUuid, sceneItemId },
          { signal },
        );
        if (signal.aborted) return;
        setDraft({ base, rect: base.rect, aspect: base.rect });
        // Never activate a dormant source to populate the bounds editor.
        if (base.current && base.enabled) {
          const frame = await client
            .request("/api/obs/source-preview", { inputUuid }, { signal })
            .catch(() => null);
          if (frame && !signal.aborted) setStill(frame.image);
        }
      } catch (reason) {
        if (!signal.aborted)
          setError(
            reason instanceof Error
              ? reason.message
              : "Could not read the placement.",
          );
      }
    }
    void load();
    return () => controller.abort();
  }, [client, inputUuid, sceneUuid, sceneItemId, attempt]);
  function reload() {
    setError("");
    setDraft(undefined);
    setStill(undefined);
    setAttempt((value) => value + 1);
  }
  const stale =
    draft && (draft.base.current !== current || draft.base.enabled !== enabled);
  const changed =
    draft && fields.some(([key]) => draft.rect[key] !== draft.base.rect[key]);
  const invalid = draft && !validSourceRect(draft.rect, draft.base.canvas);
  const blocked = !connected || working || !!stale || !!error;
  const program = draft?.base.current && draft.base.enabled;
  async function apply() {
    if (!draft || blocked || !changed || invalid) return;
    const saved = await change(
      "/api/obs/source-resize",
      {
        ...identity,
        rect: draft.rect,
        revision: draft.base.revision,
      },
      setError,
    );
    if (saved) applied();
  }
  function update(rect: SourceRect) {
    setDraft((previous) => previous && { ...previous, rect });
  }
  return (
    <Dialog
      title="Position & size"
      onClose={onClose}
      busy={working}
      xstyle={[dialogLayout.column, styles.dialog]}
    >
      <div {...stylex.props(dialogLayout.scroll)}>
        <strong {...stylex.props(styles.name)}>{title}</strong>
        {!draft && !error && <Text as="output">Reading placement…</Text>}
        {draft && (
          <div {...stylex.props(styles.editor)}>
            <div {...stylex.props(styles.picture)}>
              <SourceCanvas
                geometry={draft.base}
                rect={draft.rect}
                aspect={draft.aspect}
                still={still}
                disabled={blocked}
                change={update}
              />
              <Text size="small" tone="muted">
                Drag to move or resize from a corner. Arrow keys adjust by 1 px,
                or 10 px with Shift.
              </Text>
            </div>
            <div {...stylex.props(styles.inspector)}>
              <div {...stylex.props(styles.fields)}>
                {fields.map(([key, label]) => (
                  <NumberField
                    key={key}
                    label={label}
                    layout="stacked"
                    value={draft.rect[key]}
                    change={(value) =>
                      update(
                        editSourceRect(draft.rect, key, value, draft.aspect),
                      )
                    }
                    disabled={blocked}
                    step={1}
                    min={key === "x" || key === "y" ? -sourceRectLimit : 1}
                    max={sourceRectLimit}
                  />
                ))}
              </div>
              <CheckboxField
                label="Lock aspect ratio"
                checked={!!draft.aspect}
                disabled={blocked}
                onCheckedChange={(locked) =>
                  setDraft({ ...draft, aspect: locked ? draft.rect : null })
                }
              />
              <ActionGroup>
                <Button
                  size="small"
                  disabled={blocked}
                  onClick={() =>
                    update(centerSource(draft.rect, draft.base.canvas))
                  }
                >
                  Center
                </Button>
                <Button
                  size="small"
                  variant="quiet"
                  disabled={blocked || !changed}
                  onClick={() =>
                    setDraft({
                      ...draft,
                      rect: draft.base.rect,
                      aspect: draft.base.rect,
                    })
                  }
                >
                  Revert
                </Button>
              </ActionGroup>
              <Text tone="muted" size="small">
                Source · {draft.base.source.width} × {draft.base.source.height}{" "}
                px
              </Text>
              <Text tone="muted" size="small">
                {still
                  ? "Only this source is shown, using a still image."
                  : "The outline marks the source bounds. Other layers are hidden here."}
              </Text>
            </div>
          </div>
        )}
        {invalid && !blocked && (
          <Text role="alert" tone="warning">
            Keep part of the source on the canvas, or choose Center.
          </Text>
        )}
        {(stale || error) && (
          <ActionGroup>
            <Text role="alert" tone="danger">
              {error ||
                "The active scene or source visibility changed. Review the placement again."}
            </Text>
            <Button
              size="small"
              disabled={working || !connected}
              onClick={reload}
            >
              {changed ? "Discard edits and reload" : "Reload placement"}
            </Button>
          </ActionGroup>
        )}
      </div>
      <DialogFooter xstyle={styles.footer}>
        {!connected ? (
          <Text size="small" tone="warning">
            Waiting for the production engine.
          </Text>
        ) : (
          draft &&
          !stale && (
            <Text
              size="small"
              tone={program ? "warning" : "muted"}
              xstyle={styles.note}
            >
              {program
                ? "Applying updates the current scene immediately, including any active stream or recording."
                : draft.base.enabled
                  ? "Only this scene changes. Switch to it to see the result in Program."
                  : "This source stays hidden until you enable it in the scene."}
            </Text>
          )
        )}
        <ActionGroup align="end">
          <Button disabled={working} onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={blocked || !changed || invalid}
            onClick={() => void apply()}
          >
            {program ? "Apply to program" : "Apply"}
          </Button>
        </ActionGroup>
      </DialogFooter>
    </Dialog>
  );
}
const styles = stylex.create({
  dialog: { width: 960 },
  name: {
    fontSize: type.body,
    overflowWrap: "anywhere",
    color: colors["--text"],
  },
  editor: {
    display: "grid",
    gridTemplateColumns: {
      default: "minmax(0,1fr) 210px",
      "@media (max-width: 650px)": "minmax(0,1fr)",
    },
    alignItems: "start",
    gap: space.xl,
  },
  picture: {
    display: "flex",
    flexDirection: "column",
    gap: space.md,
    minWidth: 0,
  },
  inspector: {
    display: "flex",
    flexDirection: "column",
    gap: space.lg,
    minWidth: 0,
  },
  fields: {
    display: "grid",
    gridTemplateColumns: "repeat(2,minmax(0,1fr))",
    gap: space.md,
  },
  footer: {
    display: "flex",
    gap: space.md,
    alignItems: "center",
    flexWrap: "wrap",
    justifyContent: "flex-end",
  },
  note: { marginRight: "auto", flex: "1 1 260px" },
});
