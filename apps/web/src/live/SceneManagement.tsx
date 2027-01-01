import * as stylex from "@stylexjs/stylex";
import type { Stream3Client } from "@stream3/client";
import { SourceFraming } from "./SourceFraming";
import { Fragment, useEffect, useRef, useState } from "react";
import { Pencil, Plus, Settings2, Trash2 } from "lucide-react";
import {
  visualSourceKind,
  type ApiInput,
  type ApiOutput,
  type SourceLibrary,
} from "@stream3/contracts";
import { ActionGroup } from "../ui/ActionGroup";
import { Button, IconButton } from "../ui/Button";
import {
  ConfirmDialog,
  Dialog,
  DialogActions,
  dialogLayout,
} from "../ui/Dialog";
import { Field, Input } from "../ui/Field";
import { Text } from "../ui/Text";
import { colors, space, type } from "../ui/tokens.stylex";

type Catalog = ApiOutput<"/api/obs/source-catalog">;
type Scene = Catalog["scenes"][number];
type Source = SourceLibrary["sources"][number];
type Placement = Source["placements"][number];
type Mode = ApiInput<"/api/obs/source-frame">["mode"];
type EditPath =
  | "/api/obs/scene-create"
  | "/api/obs/scene-rename"
  | "/api/obs/scene-remove"
  | "/api/obs/source-unplace"
  | "/api/obs/source-remove"
  | "/api/obs/source-frame"
  | "/api/obs/source-resize";
export type SceneControls = {
  client: Stream3Client;
  connected: boolean;
  working: boolean;
  catalog: Catalog | null;
  change: <P extends EditPath>(
    path: P,
    body: ApiInput<P>,
    report: (error: string) => void,
  ) => Promise<boolean>;
};

export function SceneManager({ controls }: { controls: SceneControls }) {
  const [open, setOpen] = useState(false);
  const { catalog, connected, working } = controls;
  return (
    <>
      <IconButton
        variant="quiet"
        label="Manage scenes"
        disabled={!connected || working || !catalog}
        onClick={() => setOpen(true)}
      >
        <Settings2 size={15} />
      </IconButton>
      {open && catalog && (
        <SceneEditor
          {...controls}
          catalog={catalog}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function SceneEditor({
  catalog,
  change,
  connected,
  working,
  onClose,
}: SceneControls & { catalog: Catalog; onClose: () => void }) {
  const [editing, setEditing] = useState<Scene>();
  const [discard, setDiscard] = useState(false);
  const [removing, setRemoving] = useState<Scene>();
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const busy = working || !connected;
  const unchanged = (original: Scene) =>
    catalog.scenes.some(
      (scene) =>
        scene.value === original.value && scene.label === original.label,
    );
  const close = () => {
    if (name.trim() !== (editing?.label ?? "")) setDiscard(true);
    else onClose();
  };
  const stale = !!editing && !unchanged(editing);
  const canDelete = (scene: Scene) =>
    catalog.scenes.length > 1 &&
    catalog.currentSceneUuid !== scene.value &&
    unchanged(scene);
  const duplicate = catalog.scenes.some(
    (scene) => scene.value !== editing?.value && scene.label === name.trim(),
  );
  const valid =
    !busy &&
    !stale &&
    !duplicate &&
    name.trim() &&
    name.trim() !== editing?.label;
  const edit = (scene?: Scene) => {
    setEditing(scene);
    setName(scene?.label ?? "");
    setError("");
    setNotice("");
  };
  useEffect(() => {
    if (!working) input.current?.select();
  }, [editing, working]);
  const submit = async () => {
    if (!valid) return;
    setNotice("");
    const ok = editing
      ? await change(
          "/api/obs/scene-rename",
          {
            sceneUuid: editing.value,
            expectedName: editing.label,
            name: name.trim(),
          },
          setError,
        )
      : await change("/api/obs/scene-create", { name: name.trim() }, setError);
    if (ok) {
      edit();
      setNotice(
        editing
          ? "Scene renamed."
          : "Scene created. Add sources before switching to it.",
      );
    }
  };
  return (
    <Dialog
      title="Manage scenes"
      onClose={close}
      busy={working}
      initialFocus={input}
      xstyle={dialogLayout.column}
    >
      <div {...stylex.props(dialogLayout.scroll)}>
        <Text size="small" tone="muted">
          Choose a scene in Live to switch the program. You can remove an empty
          scene after switching away from it.
        </Text>
        <Field label={editing ? "Scene name" : "New scene"}>
          <Input
            ref={input}
            value={name}
            maxLength={200}
            disabled={busy || stale}
            onChange={(event) => {
              setName(event.target.value);
              setNotice("");
              setError("");
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void submit();
              }
            }}
          />
        </Field>
        <ActionGroup>
          <Button
            size="small"
            variant="primary"
            disabled={!valid}
            onClick={() => void submit()}
          >
            {!editing && <Plus size={14} />}
            {editing ? "Save name" : "Create scene"}
          </Button>
          {editing && (
            <Button size="small" disabled={working} onClick={() => edit()}>
              Cancel rename
            </Button>
          )}
        </ActionGroup>
        {!connected ? (
          <Text as="output" tone="warning">
            Waiting for the engine to reconnect.
          </Text>
        ) : stale ? (
          <Text role="alert" tone="warning">
            This scene changed. Cancel the rename and select it again.
          </Text>
        ) : duplicate ? (
          <Text role="alert" tone="warning">
            Choose a different name. A scene already uses this one.
          </Text>
        ) : error && !removing ? (
          <Text role="alert" tone="danger">
            {error}
          </Text>
        ) : notice ? (
          <Text as="output" tone="muted">
            {notice}
          </Text>
        ) : null}
        <div>
          {catalog.scenes.map((scene) => {
            const current = scene.value === catalog.currentSceneUuid;
            return (
              <div key={scene.value} {...stylex.props(styles.row)}>
                <span {...stylex.props(styles.name)}>{scene.label}</span>
                {current && (
                  <Text size="small" tone="muted">
                    Current
                  </Text>
                )}
                <IconButton
                  label={"Rename " + scene.label}
                  variant="quiet"
                  disabled={busy || !!editing || !!name}
                  onClick={() => edit(scene)}
                >
                  <Pencil size={14} />
                </IconButton>
                <IconButton
                  label={"Remove " + scene.label}
                  variant="quiet"
                  disabled={
                    busy ||
                    !!editing ||
                    !!name ||
                    current ||
                    catalog.scenes.length <= 1
                  }
                  onClick={() => {
                    setNotice("");
                    setError("");
                    setRemoving(scene);
                  }}
                >
                  <Trash2 size={14} />
                </IconButton>
              </div>
            );
          })}
        </div>
      </div>
      <DialogActions>
        <Button onClick={close} disabled={working}>
          Done
        </Button>
      </DialogActions>
      {discard && (
        <ConfirmDialog
          title="Discard scene name?"
          description="Your edits to this scene name will be lost."
          confirmLabel="Discard changes"
          onClose={() => setDiscard(false)}
          onConfirm={onClose}
        />
      )}
      {removing && (
        <ConfirmDialog
          title="Remove scene?"
          description={
            "Remove “" +
            removing.label +
            "” from your scenes? This cannot be undone."
          }
          disabled={busy || !canDelete(removing)}
          busy={working}
          confirmLabel="Remove scene"
          error={
            !canDelete(removing)
              ? "The scene changed or is in use. Review your scenes again."
              : error
          }
          onClose={() => {
            setRemoving(undefined);
            setError("");
          }}
          onConfirm={async () => {
            if (busy || !canDelete(removing)) return;
            if (
              await change(
                "/api/obs/scene-remove",
                { sceneUuid: removing.value, expectedName: removing.label },
                setError,
              )
            ) {
              setRemoving(undefined);
              setNotice("Scene removed.");
            }
          }}
        />
      )}
    </Dialog>
  );
}

const placementActions = [
  {
    description: "",
    actions: [
      ["fit", "Fit to canvas"],
      ["fill", "Fill canvas"],
      ["reset", "Reset"],
    ],
  },
  {
    description: "Inset at a quarter of the canvas size",
    actions: [
      ["top-left", "Top left"],
      ["top-right", "Top right"],
      ["bottom-left", "Bottom left"],
      ["bottom-right", "Bottom right"],
    ],
  },
  {
    description: "Layer order",
    actions: [
      ["front", "Bring to front"],
      ["back", "Send to back"],
    ],
  },
] as const satisfies readonly {
  description: string;
  actions: readonly (readonly [Mode, string])[];
}[];

export function PlacementEditor({
  source,
  placement,
  controls,
  index,
}: {
  source: Source;
  placement: Placement;
  controls: SceneControls;
  index?: number;
}) {
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [framing, setFraming] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const { connected, working, change, catalog } = controls;
  const busy = working || !connected;
  const { sceneUuid, sceneItemId } = placement;
  const scene = catalog?.scenes.find((item) => item.value === sceneUuid);
  const current = sceneUuid === catalog?.currentSceneUuid;
  const identity = { inputUuid: source.inputUuid, sceneUuid, sceneItemId };
  const visual =
    visualSourceKind(source.inputKind) || source.inputKind === "browser_source";
  const move = async (mode: Mode, label: string) => {
    if (busy || !scene) return;
    setNotice("");
    if (await change("/api/obs/source-frame", { ...identity, mode }, setError))
      setNotice(label + " applied.");
  };
  if (!scene) return null;
  const title =
    source.inputName + " in " + scene.label + (index ? " · " + index : "");
  return (
    <>
      <IconButton
        label={"Edit " + title}
        variant="quiet"
        disabled={busy}
        onClick={() => {
          setError("");
          setNotice("");
          setOpen(true);
        }}
      >
        <Settings2 size={14} />
      </IconButton>
      {open && (
        <Dialog
          title="Scene placement"
          busy={working}
          onClose={() => setOpen(false)}
          xstyle={dialogLayout.column}
        >
          <div {...stylex.props(dialogLayout.scroll)}>
            <strong {...stylex.props(styles.name)}>{title}</strong>
            <Text
              size="small"
              tone={current && placement.enabled ? "warning" : "muted"}
            >
              {!connected
                ? "Waiting for the production engine."
                : current && placement.enabled
                  ? "Visible in the current scene. Changes take effect immediately."
                  : placement.enabled
                    ? "Changes apply to this scene only."
                    : "This placement stays hidden until you enable it."}
            </Text>
            {visual && (
              <ActionGroup>
                <Button
                  size="small"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => {
                    setNotice("");
                    setError("");
                    setFraming(true);
                  }}
                >
                  Position &amp; size
                </Button>
                <Text tone="muted" size="small">
                  Preview changes before applying.
                </Text>
              </ActionGroup>
            )}
            {visual &&
              placementActions.map(({ description, actions }) => (
                <Fragment key={actions[0][0]}>
                  {description && (
                    <Text size="small" tone="muted">
                      {description}
                    </Text>
                  )}
                  <ActionGroup>
                    {actions.map(([mode, label]) => (
                      <Button
                        key={mode}
                        size="small"
                        disabled={busy}
                        onClick={() => void move(mode, label)}
                      >
                        {label}
                      </Button>
                    ))}
                  </ActionGroup>
                </Fragment>
              ))}
            {notice && (
              <Text as="output" size="small">
                {notice}
              </Text>
            )}
            {error && !confirm && (
              <Text role="alert" tone="danger">
                {error}
              </Text>
            )}
            {current && (
              <Text size="small" tone="muted">
                Switch to another scene before removing this placement.
              </Text>
            )}
          </div>
          <DialogActions>
            <Button
              disabled={busy || current}
              onClick={() => {
                setError("");
                setConfirm(true);
              }}
            >
              Remove from scene
            </Button>
            <Button disabled={working} onClick={() => setOpen(false)}>
              Done
            </Button>
          </DialogActions>
          {framing && (
            <SourceFraming
              controls={controls}
              current={current}
              enabled={placement.enabled}
              identity={identity}
              title={title}
              onClose={() => setFraming(false)}
              applied={() => {
                setNotice("Position and size applied.");
                setFraming(false);
              }}
            />
          )}
          {confirm && (
            <ConfirmDialog
              title="Remove placement?"
              confirmLabel="Remove placement"
              description={
                "Remove " +
                title +
                "? Removing the last placement also deletes the source and its settings."
              }
              busy={working}
              disabled={busy || current}
              error={current ? "This scene is now in use." : error}
              onClose={() => {
                setError("");
                setConfirm(false);
              }}
              onConfirm={async () => {
                if (busy || current) return;
                if (
                  await change("/api/obs/source-unplace", identity, setError)
                ) {
                  setConfirm(false);
                  setOpen(false);
                }
              }}
            />
          )}
        </Dialog>
      )}
    </>
  );
}

export function RemoveSource({
  source,
  controls,
}: {
  source: Source;
  controls: SceneControls;
}) {
  const [target, setTarget] = useState<string>();
  const [error, setError] = useState("");
  const { connected, working, change } = controls;
  const busy = !connected || working;
  return (
    <>
      <ActionGroup>
        <Button
          size="small"
          disabled={busy}
          onClick={() => {
            setError("");
            setTarget(source.inputName);
          }}
        >
          <Trash2 size={13} />
          Remove source
        </Button>
      </ActionGroup>
      {target && (
        <ConfirmDialog
          title="Remove source?"
          description={
            "Delete “" + target + "” and its settings? This cannot be undone."
          }
          disabled={busy || target !== source.inputName}
          busy={working}
          confirmLabel="Remove source"
          error={
            target !== source.inputName
              ? "This source has changed. Select it again."
              : error
          }
          onClose={() => setTarget(undefined)}
          onConfirm={async () => {
            if (busy || target !== source.inputName || source.placements.length)
              return;
            if (
              await change(
                "/api/obs/source-remove",
                { inputUuid: source.inputUuid, expectedName: target },
                setError,
              )
            )
              setTarget(undefined);
          }}
        />
      )}
    </>
  );
}

const styles = stylex.create({
  name: { flex: 1, overflowWrap: "anywhere", fontSize: type.body },
  row: {
    display: "flex",
    alignItems: "center",
    gap: space.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors["--line"],
    borderBottomStyle: "solid",
    paddingBlock: space.sm,
  },
});
