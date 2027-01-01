import { useObsOperation } from "../live/useObsOperation";
import { ChevronDown } from "lucide-react";
import { useObsRefreshReader } from "../live/ObsRefresh";
import {
  useEffect,
  useEffectEvent,
  useReducer,
  useRef,
  useState,
  type RefObject,
} from "react";
import { hostDesktop } from "../host-desktop";
import type { Stream3Client } from "@stream3/client";
import {
  isMacScreenCapture,
  retryCapture,
  validObsFilePath,
  validObsBrowserUrl,
  visualSourceKind,
  type ApiOutput,
} from "@stream3/contracts";
import * as stylex from "@stylexjs/stylex";
import { DialogActions } from "../ui/Dialog";
import { Button } from "../ui/Button";
import { Field, Input } from "../ui/Field";
import { Fieldset } from "../ui/Fieldset";
import { CheckboxField } from "../ui/Checkbox";
import { Popover, PopoverTrigger, PopoverPanel } from "../ui/Popover";
import { Select } from "../ui/Select";
import { ObsSourceFields } from "./ObsSourceFields";
import { Text } from "../ui/Text";
import { colors, space } from "../ui/tokens.stylex";

import { ObsSourceEditorSurface } from "./ObsSourceEditorSurface";

import { sourceSettingsTransition } from "./obs-settings";

type Source = ApiOutput<"/api/obs/source-create">;
type Props = {
  presentation?: "inline" | "dialog" | "embedded";
  client: Stream3Client;
  overlayId?: string;
  layerId?: string;
  onClose: () => void;
  onCreated?: (source: Source) => void;
  onLibraryCreated?: (source: ApiOutput<"/api/obs/library-create">) => void;
  sourceToEdit?: { inputUuid: string; inputName: string };
  disabled: boolean;
  disabledReason?: string;
  finalFocus?: RefObject<HTMLElement | null>;
};

export function ObsSourceEditor(props: Props) {
  return (
    <ObsSourceSession
      key={props.sourceToEdit?.inputUuid ?? "create"}
      {...props}
    />
  );
}

function ObsSourceSession({
  client,
  overlayId,
  layerId,
  onClose,
  onCreated,
  onLibraryCreated,
  disabled,
  disabledReason,
  finalFocus,
  sourceToEdit,
  presentation = "dialog",
}: Props) {
  const [catalog, setCatalog] =
    useState<ApiOutput<"/api/obs/source-catalog"> | null>(null);
  const [kind, setKind] = useState("");
  const [scenes, setScenes] = useState<string[]>([]);
  const [name, setName] = useState("");
  const cancel = useRef<HTMLButtonElement>(null);
  const [source, setSource] = useState<{
    inputUuid: string;
    inputName: string;
  } | null>(sourceToEdit ?? null);
  const [{ configuration, settings }, dispatchSettings] = useReducer(
    sourceSettingsTransition,
    { configuration: null, settings: {} },
  );
  const [error, setError] = useState("");
  const [retried, setRetried] = useState(false);
  const scope = useObsOperation(client, setError);
  const { operation, refreshing: loading } = scope;
  const busy = operation !== "idle";
  const [refresh, setRefresh] = useState(0);
  const [editingLocation, setEditingLocation] = useState(false);
  const invalidLocation = configuration?.fields.find(({ key, type }) => {
    const value = settings[key];
    if (typeof value !== "string") return false;
    return (
      (type === "file" && !validObsFilePath(value)) ||
      (type === "url" && !validObsBrowserUrl(value))
    );
  });
  const locationPending = editingLocation || !!invalidLocation;
  const kinds = (catalog?.kinds ?? []).filter(
    ({ value }) => !overlayId || visualSourceKind(value),
  );
  const canCreate =
    !!name.trim() &&
    kinds.some(({ value }) => value === kind) &&
    !!scenes.length;
  const unsaved = Object.keys(settings).length > 0;
  const saving = busy || (unsaved && !error && !disabled && !locationPending);
  const status =
    error && unsaved
      ? "Changes not saved."
      : saving
        ? "Saving changes…"
        : retried && !loading && !error && !disabled
          ? "Capture settings sent. Test the signal to confirm."
          : "";
  async function read(signal: AbortSignal, afterRetry = false) {
    if (source) {
      const result = await client.request(
        "/api/obs/source-configuration",
        { inputUuid: source.inputUuid },
        { signal },
      );
      signal.throwIfAborted();
      setRetried(afterRetry);
      dispatchSettings({ type: "received", configuration: result });
    } else {
      const result = await client.request(
        "/api/obs/source-catalog",
        {},
        { signal },
      );
      signal.throwIfAborted();
      setCatalog(result);
      setKind((previous) =>
        result.kinds.some(({ value }) => value === previous) ? previous : "",
      );
      setScenes((previous) =>
        previous.length
          ? previous.filter((scene) =>
              result.scenes.some(({ value }) => value === scene),
            )
          : [result.currentSceneUuid || result.scenes[0]?.value].filter(
              (value): value is string => !!value,
            ),
      );
    }
    if (!unsaved) setError("");
  }
  function submit() {
    if (disabled || locationPending || (!source && !canCreate))
      return Promise.resolve();
    return scope.run(
      source ? "settings" : "command",
      async (signal) => {
        setError("");
        if (!source) {
          if (overlayId && layerId) {
            const created = await client.request(
              "/api/obs/source-create",
              {
                overlayId,
                layerId,
                inputKind: kind,
                inputName: name.trim(),
                sceneUuid: scenes[0]!,
              },
              { signal },
            );
            signal.throwIfAborted();
            setSource(created);
            onCreated?.(created);
          } else {
            const created = await client.request(
              "/api/obs/library-create",
              { inputKind: kind, inputName: name.trim(), sceneUuids: scenes },
              { signal },
            );
            signal.throwIfAborted();
            setSource(created);
            onLibraryCreated?.(created);
          }
        } else {
          await client.request(
            "/api/obs/source-configure",
            { inputUuid: source.inputUuid, settings },
            { signal },
          );
          signal.throwIfAborted();
          dispatchSettings({ type: "acknowledged", settings });
        }
      },
      source ? read : undefined,
    );
  }
  const saveSettings = useEffectEvent(() => {
    void submit();
  });
  useEffect(() => {
    if (
      !source ||
      !configuration ||
      !unsaved ||
      busy ||
      loading ||
      locationPending ||
      disabled ||
      error
    )
      return;
    const timer = setTimeout(saveSettings, 200);
    return () => clearTimeout(timer);
  }, [
    source,
    configuration,
    settings,
    unsaved,
    busy,
    loading,
    locationPending,
    disabled,
    error,
  ]);
  const refreshSource = useEffectEvent(() => scope.read(read));
  useEffect(() => {
    void refreshSource().catch(() => {});
  }, [client, source, refresh]);
  useObsRefreshReader((signal) => scope.read(read, signal));
  const update = (key: string, value: string | number | boolean) =>
    dispatchSettings({ type: "edited", key, value });
  const chooseFile = hostDesktop(client)?.chooseObsFile;

  return (
    <ObsSourceEditorSurface
      presentation={presentation}
      dirty={source ? Object.keys(settings).length > 0 : !!(name || kind)}
      title={source ? `Configure ${source.inputName}` : "Create source"}
      onClose={onClose}
      finalFocus={finalFocus}
      fallbackFocus={cancel}
      busy={saving}
    >
      {(requestClose) => (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!source) void submit();
          }}
        >
          <Fieldset
            compact
            disabled={operation === "command" || loading || disabled}
          >
            <div {...stylex.props(styles.fields)}>
              {!source ? (
                <>
                  <Field
                    layout="row"
                    label="Type"
                    description={
                      isMacScreenCapture(kind)
                        ? "After creating the source, choose a display, window or app to capture."
                        : undefined
                    }
                  >
                    <Select
                      value={kind}
                      filterLabel={
                        kinds.length > 8 ? "Filter source types" : undefined
                      }
                      options={[{ value: "", label: "Choose type…" }, ...kinds]}
                      onValueChange={setKind}
                    />
                  </Field>
                  <Field layout="row" label="Name">
                    <Input
                      value={name}
                      required
                      maxLength={200}
                      onChange={(event) => setName(event.target.value)}
                      placeholder="Source name"
                    />
                  </Field>
                  {overlayId ? (
                    <Field layout="row" label="Scene">
                      <Select
                        filterLabel="Filter scenes"
                        value={scenes[0] ?? ""}
                        options={catalog?.scenes ?? []}
                        onValueChange={(value) => setScenes([value])}
                      />
                    </Field>
                  ) : (
                    <Popover>
                      <Field layout="row" label="Scenes">
                        <PopoverTrigger
                          render={
                            <Button
                              variant="quiet"
                              size="small"
                              xstyle={styles.sceneTrigger}
                            />
                          }
                          disabled={busy || loading || disabled}
                        >
                          {scenes.length === 1
                            ? catalog?.scenes.find(
                                (scene) => scene.value === scenes[0],
                              )?.label
                            : scenes.length
                              ? `${scenes.length} scenes`
                              : "Choose scenes…"}
                          <ChevronDown size={12} />
                        </PopoverTrigger>
                      </Field>
                      <PopoverPanel
                        title="Scenes"
                        showHeader={false}
                        width={280}
                      >
                        <div
                          {...stylex.props(styles.fields, styles.sceneChoices)}
                        >
                          {catalog?.scenes.map((scene) => (
                            <CheckboxField
                              key={scene.value}
                              label={scene.label}
                              checked={scenes.includes(scene.value)}
                              disabled={busy || loading || disabled}
                              onCheckedChange={(checked) =>
                                setScenes((previous) =>
                                  checked
                                    ? [...previous, scene.value]
                                    : previous.filter(
                                        (value) => value !== scene.value,
                                      ),
                                )
                              }
                            />
                          ))}
                        </div>
                      </PopoverPanel>
                    </Popover>
                  )}
                  {catalog && !kinds.length && (
                    <Text as="p">
                      {overlayId
                        ? "No visual sources are available. Add audio in Live → Sources."
                        : "No source types are available. Check the production engine in Capture & devices."}
                    </Text>
                  )}
                </>
              ) : (
                <>
                  {!overlayId && !sourceToEdit && (
                    <Text size="small">
                      {source.inputName} starts hidden.{" "}
                      {presentation === "embedded"
                        ? "Choose Done to test the signal and enable it in a scene."
                        : "After setup, expand the source in Live → Sources to enable it in a scene."}
                    </Text>
                  )}
                  {configuration && (
                    <ObsSourceFields
                      configuration={configuration}
                      settings={settings}
                      update={update}
                      location={{
                        editing: setEditingLocation,
                        invalidKey: editingLocation
                          ? undefined
                          : invalidLocation?.key,
                        busy,
                        browse:
                          chooseFile &&
                          ((key) => {
                            void scope.run("command", async (signal) => {
                              const path = await chooseFile();
                              signal.throwIfAborted();
                              if (path !== null) update(key, path);
                            });
                          }),
                      }}
                      buttonsDisabled={busy || unsaved}
                      onPress={(key) => {
                        if (unsaved || disabled) return;
                        void scope.run(
                          "command",
                          async (signal) => {
                            setError("");
                            await client.request(
                              "/api/obs/source-press",
                              {
                                inputUuid: source.inputUuid,
                                propertyName: key,
                              },
                              { signal },
                            );
                            signal.throwIfAborted();
                          },
                          (signal) => read(signal, key === retryCapture),
                        );
                      }}
                    />
                  )}
                </>
              )}
            </div>
          </Fieldset>
          {source && status && (
            <Text as="output" paragraph tone="muted" size="small">
              {status}
            </Text>
          )}
          {error && unsaved && (
            <Button
              type="button"
              size="small"
              disabled={busy || disabled || locationPending}
              onClick={() => setError("")}
            >
              Retry changes
            </Button>
          )}
          {loading && (
            <Text as="p" tone="muted">
              Loading source settings…
            </Text>
          )}
          {error && (
            <p role="alert" {...stylex.props(styles.error)}>
              {error}
            </p>
          )}
          {disabled && (
            <Text as="p">
              {disabledReason ??
                (!overlayId
                  ? "Retry the production engine to continue."
                  : "Check the production engine and unlock the layer to continue.")}
            </Text>
          )}
          {(presentation !== "embedded" || source || error) && (
            <Button
              type="button"
              size="small"
              variant="quiet"
              disabled={saving || loading || disabled}
              onClick={() => setRefresh((value) => value + 1)}
            >
              Refresh choices
            </Button>
          )}
          {presentation === "embedded" && !sourceToEdit ? (
            <div {...stylex.props(styles.actions)}>
              {!source && (
                <Button
                  type="submit"
                  size="small"
                  variant="primary"
                  loading={busy}
                  disabled={loading || disabled || !canCreate}
                >
                  Create
                </Button>
              )}
              <Button
                ref={cancel}
                type="button"
                size="small"
                variant="quiet"
                disabled={saving || loading}
                onClick={requestClose}
              >
                {source ? "Done" : "Cancel"}
              </Button>
            </div>
          ) : (
            (presentation === "dialog" || !source) && (
              <DialogActions inline={presentation !== "dialog"}>
                {presentation === "dialog" && (
                  <Button
                    ref={cancel}
                    type="button"
                    disabled={saving}
                    onClick={requestClose}
                  >
                    {source ? "Done" : "Cancel"}
                  </Button>
                )}
                {!source && (
                  <Button
                    type="submit"
                    variant="primary"
                    loading={busy}
                    disabled={loading || disabled || !canCreate}
                  >
                    Create source
                  </Button>
                )}
              </DialogActions>
            )
          )}
        </form>
      )}
    </ObsSourceEditorSurface>
  );
}
const styles = stylex.create({
  actions: {
    display: "flex",
    justifyContent: "flex-end",
    gap: space.sm,
    paddingBlock: space.xs,
  },
  sceneTrigger: { justifyContent: "space-between" },
  sceneChoices: {
    paddingBlock: space.sm,
    paddingInline: space.sm,
    overflowY: "auto",
  },
  fields: { display: "flex", flexDirection: "column", gap: space.sm },
  error: { color: colors["--danger"] },
});
