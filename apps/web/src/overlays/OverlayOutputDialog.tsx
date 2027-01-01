import * as stylex from "@stylexjs/stylex";
import { colors, space, type } from "../ui/tokens.stylex";
import { Section } from "../ui/Section";
import { Text } from "../ui/Text";
import { Select } from "../ui/Select";
import {
  ConfirmDialog,
  Dialog,
  DialogFooter,
  dialogLayout,
} from "../ui/Dialog";
import { Field, Input } from "../ui/Field";
import { Button, IconButton } from "../ui/Button";
import { focusStyles } from "../ui/focus.styles";
import { useEffectEvent, useEffect, useMemo, useRef, useState } from "react";
import { Check, Monitor, Plus, RefreshCw, Video, Trash2 } from "lucide-react";
import {
  overlayHasObsSources,
  type ApiInput,
  type ObsState,
  type Overlay,
  type Snapshot,
} from "@stream3/contracts";

type Placement = ApiInput<"/api/obs/remove-placement">;
type Detach = ApiInput<"/api/obs/detach">;
type Removal = {
  key: string;
  hostId: string;
  trigger: HTMLButtonElement;
} & (
  | {
      type: "placement";
      target: Placement;
      position: number | null;
    }
  | { type: "source"; target: Detach }
);
export function OverlayOutputDialog({
  overlay,
  output,
  obs,
  online,
  hostId,
  error,
  onClose,
  onConnections,
  onInstall,
  onDetach,
  onRemovePlacement,
  onRefresh,
}: {
  overlay: Pick<Overlay, "id" | "name">;
  output: Pick<Snapshot["output"], "published" | "version">;
  obs: ObsState;
  online: boolean;
  hostId: string;
  error: string;
  onClose: () => void;
  onConnections: () => void;
  onRefresh: () => Promise<boolean>;
  onRemovePlacement: (placement: Placement) => Promise<boolean>;
  onDetach: (source: Detach) => Promise<boolean>;
  onInstall: (
    id: string,
    sceneName: string,
    createScene: boolean,
  ) => Promise<
    { inputName: string; sceneName: string; reused: boolean } | undefined
  >;
}) {
  const [target, setTarget] = useState(() =>
    obs.scenes.includes(obs.currentScene)
      ? `scene:${obs.currentScene}`
      : obs.scenes.length
        ? `scene:${obs.scenes[0]}`
        : "new",
  );
  const [name, setName] = useState(`stream3 | ${overlay.name}`);
  const published = output.published;
  const native = published && overlayHasObsSources(published);
  const [localError, setLocalError] = useState("");
  const [pending, setPending] = useState("");
  const [result, setResult] = useState("");
  // A retained snapshot cannot revive a review after a connection interruption.
  // Only a refresh started for this connection can make its placements actionable.
  const { connectionToken } = obs;
  const ready = online && obs.connected && !!connectionToken && !obs.error;
  const collection = useMemo(
    () => ({ ready, hostId, overlayId: overlay.id, connectionToken }),
    [ready, hostId, overlay.id, connectionToken],
  );
  const [checked, setChecked] = useState<typeof collection | null>(null);
  const fresh = ready && checked === collection;
  const [removal, setRemoval] = useState<Removal | null>(null);
  const finalFocus = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const refreshButton = useRef<HTMLButtonElement>(null);

  async function run(key: string, operation: () => Promise<void>) {
    setPending(key);
    setResult("");
    setLocalError("");
    try {
      await operation();
    } catch (reason) {
      setLocalError(
        reason instanceof Error
          ? reason.message
          : "Could not update the scene. Try again.",
      );
    } finally {
      setPending("");
    }
  }
  const refreshAttempt = useRef(0);
  const refresh = () =>
    run("refresh", async () => {
      const attempt = ++refreshAttempt.current;
      setChecked(null);
      const ok = await onRefresh();
      if (ok && attempt === refreshAttempt.current) setChecked(collection);
    });
  const refreshObs = useEffectEvent(onRefresh);
  useEffect(() => {
    if (!collection.ready) return;
    const attempt = ++refreshAttempt.current;
    let active = true;
    void refreshObs().then(
      (value) => {
        if (value && active && refreshAttempt.current === attempt)
          setChecked(collection);
      },
      (reason) => {
        if (active && refreshAttempt.current === attempt)
          setLocalError(
            reason instanceof Error
              ? reason.message
              : "Could not refresh scenes",
          );
      },
    );
    return () => {
      active = false;
    };
  }, [collection]);
  if (target !== "new" && !obs.scenes.includes(target.slice(6)))
    setTarget("new");
  const sources = (obs.overlaySources ?? []).filter(
    (source) => source.overlayId === overlay.id && source.hostId === hostId,
  );
  const sceneNames = [
    ...new Set(sources.flatMap((source) => source.scenes)),
  ].sort((a, b) => a.localeCompare(b));
  const unused = sources.filter((source) => !source.scenes.length);
  const createScene = target === "new",
    sceneName = createScene ? name.trim() : target.slice(6);
  const alreadyAdded = !createScene && sceneNames.includes(sceneName);
  const disabled = !!pending || !fresh || !obs.connected;
  function canRemove(review: Removal) {
    if (
      !fresh ||
      !obs.connected ||
      review.hostId !== hostId ||
      review.target.connectionToken !== connectionToken ||
      review.target.overlayId !== overlay.id
    )
      return false;
    const source = sources.find(
      (item) => item.inputName === review.target.inputName,
    );
    if (!source) return false;
    if (review.type === "source") return !source.scenes.length;
    const { sceneName, containerName, sceneItemId } = review.target;
    if (
      review.target.expectedCurrent !== (sceneName === obs.currentScene) ||
      !source.scenes.includes(sceneName) ||
      !obs.scenes.includes(sceneName)
    )
      return false;
    const placements =
      source.placements?.filter((item) => item.sceneName === sceneName) ?? [];
    const item = placements[(review.position ?? 1) - 1];
    return (
      !!item?.removable &&
      item.containerName === containerName &&
      item.sceneItemId === sceneItemId
    );
  }
  if (removal && (!fresh || (!pending && !canRemove(removal)))) {
    setRemoval(null);
    setLocalError(
      "The scene or source changed. Refresh scenes and review it again.",
    );
  }
  function remove() {
    if (!removal || pending || !canRemove(removal)) return;
    void run(removal.key, async () => {
      const removed =
        removal.type === "placement"
          ? await onRemovePlacement(removal.target)
          : await onDetach(removal.target);
      if (!removed) {
        setLocalError(
          "Could not remove the source. Refresh scenes and try again.",
        );
        return;
      }
      finalFocus.current = refreshButton.current ?? heading.current;
      setRemoval(null);
      setResult(
        removal.type === "placement"
          ? `Removed from ${removal.target.sceneName}.`
          : "Unused source removed.",
      );
    });
  }
  return (
    <Dialog
      title="Built-in scene output"
      xstyle={dialogLayout.column}
      onClose={onClose}
      busy={!!pending}
      dismissOnOutsidePress
    >
      <div {...stylex.props(styles.design)}>
        <Text xstyle={styles.designName} title={overlay.name}>
          {overlay.name}
        </Text>
        <Text tone="muted" size="small">
          {published ? `Published v${output.version}` : "Unpublished"}
        </Text>
        {published && (
          <Text tone="muted" size="small">
            {published.width} × {published.height}
          </Text>
        )}
      </div>
      {native && (
        <div {...stylex.props(styles.native)}>
          <Video size={15} aria-hidden="true" />
          <Text>Capture sources and graphics</Text>
        </div>
      )}
      {obs.connected && (
        <form
          {...stylex.props(styles.install)}
          onSubmit={(event) => {
            event.preventDefault();
            if (!sceneName || disabled || !published || alreadyAdded) return;
            void run("install", async () => {
              const installed = await onInstall(
                overlay.id,
                sceneName,
                createScene,
              );
              if (installed) {
                setTarget(`scene:${installed.sceneName}`);
                setResult(`Added to ${installed.sceneName}.`);
              }
            });
          }}
        >
          <Field label="Scene">
            <div {...stylex.props(styles.row)}>
              <Select
                xstyle={styles.details}
                id="output-scene"
                filterLabel="Filter scenes"
                value={target}
                disabled={disabled}
                onValueChange={(selectedValue) => {
                  setTarget(selectedValue);
                  setResult("");
                }}
                options={[
                  ...obs.scenes.map((scene) => ({
                    value: `scene:${scene}`,
                    label: sceneNames.includes(scene)
                      ? `${scene} | Added`
                      : scene,
                  })),
                  { value: "new", label: "New scene…" },
                ]}
              />
              <Button
                loading={pending === "install"}
                type="submit"
                variant={alreadyAdded ? "default" : "primary"}
                disabled={disabled || !sceneName || !published || alreadyAdded}
              >
                {alreadyAdded ? <Check size={14} /> : <Plus size={14} />}
                {alreadyAdded ? "Added" : "Add to scene"}
              </Button>
            </div>
          </Field>
          {createScene && (
            <Input
              xstyle={styles.newScene}
              aria-label="New scene name"
              placeholder="New scene name"
              required
              maxLength={200}
              value={name}
              disabled={disabled}
              onChange={(event) => setName(event.target.value)}
            />
          )}
          {!published && (
            <p {...stylex.props(styles.hint)}>
              Publish this overlay before adding it to a scene.
            </p>
          )}
        </form>
      )}
      <div {...stylex.props(styles.body)}>
        <section
          {...stylex.props(styles.scenes)}
          aria-labelledby="output-scenes-heading"
        >
          <div {...stylex.props(styles.heading)}>
            <h4
              ref={heading}
              tabIndex={-1}
              {...stylex.props(styles.sectionTitle, focusStyles.visible)}
              id="output-scenes-heading"
            >
              Scenes using this overlay
            </h4>
            {obs.connected && (
              <>
                <span
                  {...stylex.props(styles.muted)}
                  aria-label={`${sceneNames.length} ${sceneNames.length === 1 ? "scene" : "scenes"}`}
                >
                  {sceneNames.length}
                </span>
                <IconButton
                  ref={refreshButton}
                  loading={pending === "refresh"}
                  type="button"
                  variant="quiet"
                  label="Refresh scenes"
                  disabled={!!pending || !online}
                  onClick={() => void refresh()}
                >
                  <RefreshCw size={14} />
                </IconButton>
              </>
            )}
          </div>
          {!online ? (
            <p {...stylex.props(styles.hint)}>
              Waiting for the studio to reconnect.
            </p>
          ) : !obs.connected ? (
            <div {...stylex.props(styles.empty)}>
              <p>
                Retry the production engine to see where this overlay is used.
              </p>
              <Button type="button" onClick={onConnections}>
                Open Capture &amp; devices
              </Button>
            </div>
          ) : !fresh ? (
            <p {...stylex.props(styles.hint)}>
              {pending === "refresh"
                ? "Checking scenes…"
                : "Refresh to check this scene collection."}
            </p>
          ) : sceneNames.length ? (
            <ul {...stylex.props(styles.list)}>
              {sceneNames.map((scene) => (
                <li key={scene} {...stylex.props(styles.scene)}>
                  <span {...stylex.props(styles.icon)} aria-hidden="true">
                    <Monitor size={15} />
                  </span>
                  <div {...stylex.props(styles.details)}>
                    <div {...stylex.props(styles.row)}>
                      <strong
                        {...stylex.props(styles.sceneTitle)}
                        title={scene}
                      >
                        {scene}
                      </strong>
                      {scene === obs.currentScene && (
                        <Text tone="muted" size="small">
                          Current scene
                        </Text>
                      )}
                    </div>
                    {sources
                      .filter((source) => source.scenes.includes(scene))
                      .map((source) => {
                        const placements = (source.placements ?? []).filter(
                          (placement) => placement.sceneName === scene,
                        );
                        return placements.length ? (
                          placements.map((placement, index) => {
                            const key = `${source.inputName}:${scene}:${placement.containerName}:${placement.sceneItemId}:${index}`;
                            return (
                              <div {...stylex.props(styles.row)} key={key}>
                                <div {...stylex.props(styles.details)}>
                                  <span
                                    {...stylex.props(styles.sourceName)}
                                    title={source.inputName}
                                  >
                                    {source.inputName}
                                    {placements.length > 1
                                      ? ` | ${index + 1}`
                                      : ""}
                                  </span>
                                  {placement.path.length > 0 && (
                                    <Text as="p" tone="muted" size="small">
                                      Via {placement.path.join(" › ")}
                                    </Text>
                                  )}
                                  {!placement.removable && (
                                    <Text as="p" tone="muted" size="small">
                                      Shared placement
                                    </Text>
                                  )}
                                </div>
                                <Button
                                  loading={pending === key}
                                  type="button"
                                  variant="danger"
                                  size="small"
                                  title={
                                    placement.removable
                                      ? `Remove only this placement from ${scene}`
                                      : `This placement is shared through ${placement.containerName}. Manage the parent scene in Live.`
                                  }
                                  aria-label={`Remove ${source.inputName} from ${scene}${placements.length > 1 ? `, placement ${index + 1}` : ""}`}
                                  disabled={disabled || !placement.removable}
                                  onClick={(event) => {
                                    if (!connectionToken) return;
                                    finalFocus.current = heading.current;
                                    setLocalError("");
                                    setRemoval({
                                      type: "placement",
                                      trigger: event.currentTarget,
                                      key,
                                      hostId,
                                      position:
                                        placements.length > 1
                                          ? index + 1
                                          : null,
                                      target: {
                                        connectionToken,
                                        overlayId: overlay.id,
                                        inputName: source.inputName,
                                        sceneName: scene,
                                        expectedCurrent:
                                          scene === obs.currentScene,
                                        containerName: placement.containerName,
                                        sceneItemId: placement.sceneItemId,
                                      },
                                    });
                                  }}
                                >
                                  <Trash2 size={13} />
                                </Button>
                              </div>
                            );
                          })
                        ) : (
                          <p
                            {...stylex.props(styles.hint)}
                            key={source.inputName}
                          >
                            {source.inputName} | refresh for placement details.
                          </p>
                        );
                      })}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p {...stylex.props(styles.hint)}>Not added to any scenes yet.</p>
          )}
          {fresh && unused.length > 0 && (
            <Section
              title="Unused sources"
              hint={String(unused.length)}
              open={false}
            >
              {unused.map((source) => (
                <div {...stylex.props(styles.row)} key={source.inputName}>
                  <span
                    {...stylex.props(styles.sourceName)}
                    title={source.inputName}
                  >
                    {source.inputName}
                  </span>
                  <Button
                    loading={pending === source.inputName}
                    type="button"
                    variant="danger"
                    size="small"
                    disabled={disabled}
                    onClick={(event) => {
                      if (!connectionToken) return;
                      finalFocus.current = heading.current;
                      setLocalError("");
                      setRemoval({
                        type: "source",
                        trigger: event.currentTarget,
                        key: source.inputName,
                        hostId,
                        target: {
                          connectionToken,
                          overlayId: overlay.id,
                          inputName: source.inputName,
                          unusedOnly: true,
                        },
                      });
                    }}
                    aria-label={`Delete unused source ${source.inputName}`}
                  >
                    <Trash2 size={13} /> Delete
                  </Button>
                </div>
              ))}
            </Section>
          )}
        </section>
      </div>
      <DialogFooter>
        {!removal && (error || localError) ? (
          <Text as="p" tone="danger" xstyle={styles.feedback} role="alert">
            {localError || error}
          </Text>
        ) : (
          <output {...stylex.props(styles.feedback)}>{result}</output>
        )}
      </DialogFooter>
      {removal && (
        <ConfirmDialog
          title={
            removal.type === "placement"
              ? `Remove “${removal.target.inputName}”${removal.position ? ` (placement ${removal.position})` : ""} from “${removal.target.sceneName}”?`
              : `Delete unused source “${removal.target.inputName}”?`
          }
          description={
            removal.type === "placement"
              ? `${removal.target.expectedCurrent ? "This is the current scene. Removing this placement changes the output immediately. " : ""}Only this placement will be removed. Other placements and the overlay are kept.`
              : "This deletes the unused browser source. The overlay is kept."
          }
          confirmLabel={
            removal.type === "placement" ? "Remove placement" : "Delete source"
          }
          finalFocus={finalFocus}
          error={localError ? error || localError : undefined}
          busy={!!pending}
          onClose={() => {
            finalFocus.current = removal.trigger;
            setRemoval(null);
          }}
          onConfirm={remove}
        />
      )}
    </Dialog>
  );
}

const styles = stylex.create({
  design: {
    flexShrink: 0,
    display: "flex",
    flexWrap: "wrap",
    gap: space.md,
    alignItems: "baseline",
    marginBottom: space.lg,
  },
  designName: {
    flex: 1,
    minWidth: 0,
    fontSize: type.title,
    fontWeight: 600,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  native: {
    display: "flex",
    alignItems: "center",
    gap: space.md,
    color: colors["--accent"],
    marginBottom: space.md,
  },
  install: { flexShrink: 0, marginBottom: space.lg },
  body: { minWidth: 0, minHeight: 0, overflowY: "auto" },
  scenes: { paddingBottom: space.lg },
  heading: { display: "flex", alignItems: "center", gap: space.md },
  sectionTitle: {
    marginBlock: 0,
    marginInline: 0,
    fontSize: type.body,
    fontWeight: 500,
  },
  muted: { color: colors["--muted"], fontSize: type.label },
  list: {
    listStyle: "none",
    paddingBlock: 0,
    paddingInline: 0,
    marginBlock: 0,
    marginInline: 0,
  },
  scene: {
    display: "flex",
    gap: space.md,
    paddingBlock: space.md,
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors["--line"],
  },
  icon: {
    display: "grid",
    placeItems: "center",
    width: 28,
    height: 28,
    flexShrink: 0,
    color: colors["--muted"],
  },
  details: { flex: 1, minWidth: 0 },
  row: { display: "flex", alignItems: "center", gap: space.md, minWidth: 0 },
  sceneTitle: {
    flex: 1,
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    fontSize: type.body,
    fontWeight: 500,
  },
  sourceName: {
    flex: 1,
    minWidth: 0,
    display: "block",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    color: colors["--muted"],
    fontSize: type.label,
  },
  hint: { marginTop: space.md, color: colors["--muted"], fontSize: type.label },
  empty: {
    display: "grid",
    justifyItems: "start",
    gap: space.md,
    paddingBlock: space.md,
  },
  newScene: { marginTop: space.md },
  feedback: {
    marginBlock: 0,
    fontSize: type.label,
    ":empty": { display: "none" },
  },
});
