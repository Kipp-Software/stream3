import { useObsRefreshReader } from "./ObsRefresh";
import { useObsOperation } from "./useObsOperation";
import {
  SceneManager,
  PlacementEditor,
  RemoveSource,
  type SceneControls,
} from "./SceneManagement";
import { SourceCheck } from "./SourceCheck";
import {
  ChevronRight,
  AudioLines,
  Pencil,
  SlidersHorizontal,
  Sparkles,
  Plus,
  RotateCcw,
} from "lucide-react";
import { Popover, PopoverTrigger, PopoverPanel } from "../ui/Popover";
import * as stylex from "@stylexjs/stylex";
import { styles } from "./production.stylex";
import { Button, IconButton } from "../ui/Button";
import { Field, Input } from "../ui/Field";
import { CheckboxField } from "../ui/Checkbox";
import { Text } from "../ui/Text";
import {
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import type { Stream3Client } from "@stream3/client";
import type {
  AudioOutput,
  AudioValues,
  SourceLibrary,
  SegmentState,
  ApiOutput,
} from "@stream3/contracts";

import { TabPanel, TabSelector } from "../ui/PanelTabs";
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsiblePanel,
} from "../ui/Collapsible";
import { ObsSourceEditor } from "../editor/ObsSourceEditor";
import { SourceFiltersEditor } from "./SourceFiltersEditor";
import { OutputRouting, AudioMixer, useAudioMix } from "./AudioWorkspace";
import { ShowSegments } from "./ShowSegments";
import { audioPatch } from "./audio-drafts";
type LibrarySource = SourceLibrary["sources"][number];
type SourcePanel =
  | { kind: "closed"; revealed?: string }
  | { kind: "create"; created?: string };
type Tab = "scenes" | "sources" | "audio" | "outputs" | "segments";
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const sourceCategories = [
  { label: "Browser sources", kinds: ["browser_source"] },
  {
    label: "Cameras",
    kinds: [
      "macos-avcapture",
      "macos-avcapture-fast",
      "dshow_input",
      "v4l2_input",
      "pipewire-camera-source",
    ],
  },
  {
    label: "Audio",
    kinds: [
      "coreaudio_input_capture",
      "sck_audio_capture",
      "wasapi_input_capture",
      "wasapi_output_capture",
      "wasapi_process_output_capture",
      "pulse_input_capture",
      "pulse_output_capture",
      "alsa_input_capture",
      "jack_output_capture",
    ],
  },
  {
    label: "Screen & window capture",
    kinds: [
      "screen_capture",
      "sck_video_capture",
      "syphon-input",
      "window_capture",
      "monitor_capture",
      "game_capture",
      "xshm_input",
      "xcomposite_input",
      "pipewire-screen-capture-source",
    ],
  },
  { label: "Media", kinds: ["ffmpeg_source", "vlc_source"] },
  {
    label: "Images & color",
    kinds: ["image_source", "slideshow", "color_source"],
  },
  {
    label: "Text",
    kinds: ["text_ft2_source", "text_gdiplus"],
  },
] as const;
function sourceGroups(sources: readonly LibrarySource[]) {
  const groups = [
    ...sourceCategories.map(({ label }) => ({
      label: String(label),
      sources: [] as LibrarySource[],
    })),
    { label: "Other sources", sources: [] as LibrarySource[] },
  ];
  for (const source of sources) {
    const kind = source.inputKind.replace(/_v\d+$/, "");
    const index = sourceCategories.findIndex(({ kinds }) =>
      (kinds as readonly string[]).includes(kind),
    );
    groups[index < 0 ? groups.length - 1 : index]!.sources.push(source);
  }
  return groups.filter((group) => group.sources.length);
}
export function ProductionWorkspace({
  client,
  connected,
  outputsRunning,
  sourceRevision,
  createSourceRef,
  children,
}: {
  client: Stream3Client;
  connected: boolean;
  outputsRunning: boolean;
  sourceRevision: string;
  createSourceRef?: RefObject<(() => void) | null>;
  children: ReactNode;
}) {
  const [activeTest, setActiveTest] = useState("");
  const [tab, setTab] = useState<Tab>("scenes");
  const [library, setLibrary] = useState<SourceLibrary | null>(null);
  const [output, setOutput] = useState<AudioOutput | null>(null);
  const [segments, setSegments] = useState<SegmentState | null>(null);
  const [catalog, setCatalog] =
    useState<ApiOutput<"/api/obs/source-catalog"> | null>(null);
  const [error, setError] = useState("");
  const [readError, setReadError] = useState("");
  const scope = useObsOperation(client, setReadError);
  const [working, setBusy] = useState(false);
  const busy = working || !connected;
  const pending = useRef(false);
  const inFlight = useRef<Promise<boolean> | null>(null);
  const [revision, setRevision] = useState(0);
  const [panel, setPanel] = useState<SourcePanel>({ kind: "closed" });
  const sourceTrigger = useRef<Element | null>(null);
  const createButton = useRef<HTMLButtonElement>(null);
  const sourceSetup = useRef<HTMLDivElement>(null);
  function createSource() {
    if (tab === "sources" && panel.kind === "create") {
      sourceSetup.current?.focus();
      return;
    }
    sourceTrigger.current = document.activeElement;
    setTab("sources");
    setPanel((current) =>
      current.kind === "create" ? current : { kind: "create" },
    );
  }
  useImperativeHandle(createSourceRef, () => createSource);
  useEffect(() => {
    if (panel.kind === "create") {
      if (!panel.created) sourceSetup.current?.focus();
      return;
    }
    if (panel.revealed) {
      sourceTrigger.current = null;
      return;
    }
    const trigger = sourceTrigger.current;
    if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
    else if (trigger) createButton.current?.focus();
    sourceTrigger.current = null;
  }, [panel]);
  async function read(signal: AbortSignal) {
    await inFlight.current;
    if (!connected || signal.aborted) return;
    const results = await Promise.allSettled([
      client.request("/api/obs/library", {}, { signal }),
      client.request("/api/obs/audio-output", {}, { signal }),
      client.request("/api/obs/segments", {}, { signal }),
      client.request("/api/obs/source-catalog", {}, { signal }),
    ]);
    if (signal.aborted) return;
    const [library, output, segments, catalog] = results;
    if (library.status === "fulfilled") setLibrary(library.value);
    if (output.status === "fulfilled") setOutput(output.value);
    if (segments.status === "fulfilled") setSegments(segments.value);
    if (catalog.status === "fulfilled") setCatalog(catalog.value);
    const failures = results.filter((result) => result.status === "rejected");
    if (failures.length) {
      throw new Error(
        [...new Set(failures.map((result) => message(result.reason)))].join(
          "\n",
        ),
      );
    }
    setReadError("");
  }
  const refreshReader = useEffectEvent((signal: AbortSignal) =>
    scope.read(read, signal),
  );
  useEffect(() => {
    if (!connected) return;
    const abort = new AbortController();
    void refreshReader(abort.signal).catch(() => {});
    return () => abort.abort();
  }, [client, revision, connected, sourceRevision]);
  useObsRefreshReader((signal) => scope.read(read, signal));
  function run(
    action: () => Promise<unknown>,
    refresh = true,
    report: (failure: string) => void = setError,
  ) {
    if (pending.current || !connected) return Promise.resolve(false);
    const task = execute(action, refresh, report);
    inFlight.current = task;
    return task;
  }
  async function execute(
    action: () => Promise<unknown>,
    refresh: boolean,
    report: (failure: string) => void,
  ) {
    pending.current = true;
    setBusy(true);
    report("");
    try {
      await action();
      if (refresh) setRevision((r) => r + 1);
      return true;
    } catch (e) {
      report(message(e));
      setRevision((r) => r + 1);
      return false;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  const controls: SceneControls = {
    client,
    connected,
    working,
    catalog,
    change: (path, input, report) =>
      run(() => client.request(path, input), true, report),
  };
  function sourcePanel() {
    const close = () => {
      setPanel((current) =>
        current.kind === "create"
          ? { kind: "closed", revealed: current.created }
          : current,
      );
      setRevision((r) => r + 1);
    };
    switch (panel.kind) {
      case "closed":
        return null;
      case "create":
        return (
          <ObsSourceEditor
            presentation="embedded"
            client={client}
            disabled={busy}
            onLibraryCreated={({ inputUuid }) =>
              setPanel({ kind: "create", created: inputUuid })
            }
            onClose={close}
          />
        );
      default: {
        const unreachable: never = panel;
        return unreachable;
      }
    }
  }
  const applyAudio = (
    inputUuid: string,
    expected: AudioValues,
    values: AudioValues,
  ) =>
    run(async () => {
      const patch = audioPatch(expected, values);
      await client.request("/api/obs/audio-update", {
        inputUuid,
        expected,
        patch,
      });
      setLibrary(
        (current) =>
          current && {
            ...current,
            sources: current.sources.map((source) =>
              source.inputUuid === inputUuid && source.audio
                ? {
                    ...source,
                    audio: { ...source.audio, ...patch },
                  }
                : source,
            ),
          },
      );
    }, false);
  const mix = useAudioMix({
    sources: library?.sources ?? [],
    busy,
    disabled: !connected,
    apply: applyAudio,
  });
  // A first connection has no controls to show. Keep loaded editors mounted
  // on a disconnect so drafts survive while the engine reconnects.
  if (!connected && !library && !output && panel.kind === "closed") return null;
  return (
    <section aria-label="Show controls" {...stylex.props(styles.workspace)}>
      <TabSelector
        label="Show controls"
        headerStyle={styles.sourceToolbar}
        value={tab}
        onValueChange={setTab}
        options={[
          { value: "scenes", label: "Scenes" },
          { value: "sources", label: "Sources" },
          { value: "audio", label: "Mixer" },
          { value: "outputs", label: "Stream & VOD" },
          { value: "segments", label: "Segments" },
        ]}
        actions={
          tab === "scenes" ? (
            <SceneManager controls={controls} />
          ) : (
            tab === "sources" && (
              <IconButton
                variant="quiet"
                ref={createButton}
                label="Create source"
                disabled={busy || panel.kind === "create"}
                onClick={createSource}
              >
                <Plus size={15} />
              </IconButton>
            )
          )
        }
      >
        {!connected && (
          <Text as="output" paragraph>
            Controls paused. Unsaved edits are kept here.
          </Text>
        )}
        <TabPanel value="scenes" xstyle={[styles.scroll, styles.overview]}>
          <div {...stylex.props(styles.sceneList)}>{children}</div>
          <section
            aria-label="Audio levels"
            {...stylex.props(styles.audioOverview)}
          >
            <div {...stylex.props(styles.audioOverviewHeading)}>
              <AudioLines size={13} />
              Audio levels
              <Button
                size="small"
                variant="quiet"
                xstyle={styles.openMixer}
                onClick={() => setTab("audio")}
              >
                Mixer <ChevronRight size={12} />
              </Button>
            </div>
            <div {...stylex.props(styles.channelList)}>
              {!library && !error && !readError && connected && (
                <Text as="p">Loading audio…</Text>
              )}
              {library && (
                <AudioMixer
                  compact
                  client={client}
                  active={connected && tab === "scenes"}
                  sources={library.sources}
                  output={output}
                  disabled={!connected}
                  mix={mix}
                />
              )}
            </div>
          </section>
        </TabPanel>
        <div
          {...stylex.props(styles.scroll, tab === "scenes" && styles.hidden)}
        >
          {connected && !library && !error && !readError && (
            <Text as="p">Loading show controls…</Text>
          )}
          <TabPanel value="sources">
            <div>
              {panel.kind === "create" && (
                <div
                  ref={sourceSetup}
                  tabIndex={-1}
                  {...stylex.props(styles.sourceCreation)}
                >
                  {sourcePanel()}
                </div>
              )}
              <div>
                {sourceGroups(
                  (library?.sources ?? []).filter(
                    (source) =>
                      panel.kind !== "create" ||
                      panel.created !== source.inputUuid,
                  ),
                ).map((group) => (
                  <section key={group.label} aria-label={group.label}>
                    <div {...stylex.props(styles.sourceGroupLabel)}>
                      <Text size="small" tone="muted">
                        {group.label}
                      </Text>
                    </div>
                    {group.sources.map((source) => (
                      <div key={source.inputUuid}>
                        <SourceRow
                          key={source.inputUuid}
                          source={source}
                          controls={controls}
                          newlyCreated={
                            panel.kind === "closed" &&
                            panel.revealed === source.inputUuid
                          }
                          active={tab === "sources"}
                          activeTest={activeTest}
                          onTest={setActiveTest}
                          scene={(sceneUuid, enabled) =>
                            run(() =>
                              client.request("/api/obs/source-scene", {
                                inputUuid: source.inputUuid,
                                sceneUuid,
                                enabled,
                              }),
                            )
                          }
                          busy={busy}
                          rename={(name) =>
                            run(() =>
                              client.request("/api/obs/source-rename", {
                                expectedName: source.inputName,
                                inputUuid: source.inputUuid,
                                name,
                              }),
                            )
                          }
                          placement={(placement, enabled) =>
                            run(() =>
                              client.request("/api/obs/source-placement", {
                                inputUuid: source.inputUuid,
                                sceneUuid: placement.sceneUuid,
                                sceneItemId: placement.sceneItemId,
                                group: placement.group,
                                enabled,
                              }),
                            )
                          }
                          client={client}
                          refresh={() => setRevision((r) => r + 1)}
                        />
                      </div>
                    ))}
                  </section>
                ))}
              </div>
              {library &&
                !library.sources.length &&
                panel.kind === "closed" && (
                  <div {...stylex.props(styles.empty)}>
                    <Text as="p">
                      Use + to add a camera, screen capture, media or audio
                      source.
                    </Text>
                  </div>
                )}
            </div>
          </TabPanel>
          <TabPanel value="outputs">
            {output && (
              <OutputRouting
                key={output.profile}
                output={output}
                outputsRunning={outputsRunning}
                busy={busy}
                save={(vodEnabled, expected) =>
                  run(async () => {
                    await client.request("/api/obs/audio-output-save", {
                      expected,
                      vodEnabled,
                    });
                    setOutput(
                      (current) => current && { ...current, vodEnabled },
                    );
                  })
                }
              />
            )}
          </TabPanel>
          <TabPanel value="audio">
            {library && (
              <AudioMixer
                client={client}
                active={connected && tab === "audio"}
                sources={library.sources}
                output={output}
                disabled={!connected}
                mix={mix}
              />
            )}
          </TabPanel>
          <TabPanel value="segments">
            {segments && library && catalog && (
              <ShowSegments
                client={client}
                state={segments}
                sources={library.sources}
                scenes={catalog.scenes}
                disabled={!connected}
                busy={busy}
                run={run}
                setState={setSegments}
              />
            )}
          </TabPanel>
        </div>
      </TabSelector>
      {(error || readError) && (
        <p role="alert" {...stylex.props(styles.error)}>
          {error || readError}
        </p>
      )}
      {segments?.active && (
        <div {...stylex.props(styles.footer)}>
          <Text size="small" tone="muted">
            {segments.active.name}
          </Text>
          {segments?.active && (
            <Button
              size="small"
              variant="primary"
              disabled={busy}
              onClick={() => {
                const active = segments.active;
                if (active)
                  void run(async () =>
                    setSegments(
                      await client.request("/api/obs/segment-return", {
                        id: active.id,
                        collection: segments.collection,
                      }),
                    ),
                  );
              }}
            >
              <RotateCcw size={13} /> Return
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
function SourceRow({
  controls,
  newlyCreated,
  active,
  activeTest,
  onTest,
  scene,
  placement,
  source,
  busy,
  rename,
  client,
  refresh,
}: {
  controls: SceneControls;
  newlyCreated: boolean;
  activeTest: string;
  onTest: (id: string) => void;
  active: boolean;
  scene: (sceneUuid: string, enabled: boolean) => Promise<boolean>;
  placement: (
    placement: LibrarySource["placements"][number],
    enabled: boolean,
  ) => Promise<boolean>;
  source: LibrarySource;
  busy: boolean;
  rename: (name: string) => Promise<boolean>;
  client: Stream3Client;
  refresh: () => void;
}) {
  type Content = "closed" | "scenes" | "configure" | "filters";
  const [content, setContent] = useState<Content>(
    newlyCreated ? "scenes" : "closed",
  );
  const sceneTrigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (newlyCreated) sceneTrigger.current?.focus();
  }, [newlyCreated]);
  const [visited, setVisited] = useState({ configure: false, filters: false });
  const expanded = content !== "closed";
  const toggle = (next: Exclude<Content, "closed">) => {
    if (next !== "scenes")
      setVisited((current) => ({ ...current, [next]: true }));
    setContent((current) => (current === next ? "closed" : next));
  };
  const close = () => {
    setContent("closed");
    refresh();
  };
  const [nameDraft, setName] = useState<{
    expected: string;
    value: string;
  } | null>(null);
  const name = nameDraft?.value ?? source.inputName;
  const managedOverlay =
    source.inputKind === "browser_source" && !source.configurable;
  const staleName = !!nameDraft && nameDraft.expected !== source.inputName;
  return (
    <Collapsible
      open={expanded}
      onOpenChange={(open) => setContent(open ? "scenes" : "closed")}
      render={
        <div {...stylex.props(styles.sourceTile, stylex.defaultMarker())} />
      }
    >
      <CollapsibleTrigger
        ref={sceneTrigger}
        render={<Button variant="quiet" xstyle={styles.sourceTileTrigger} />}
        aria-label={`Scenes using ${source.inputName}`}
        title="Scene visibility"
      />
      <div {...stylex.props(styles.summary, styles.sourceTileHeading)}>
        <div {...stylex.props(styles.identity)}>
          <span title={source.inputName} {...stylex.props(styles.title)}>
            {source.inputName}
          </span>
        </div>
        <div {...stylex.props(styles.sourceTileActions)}>
          {!managedOverlay && (
            <>
              <Popover>
                <PopoverTrigger
                  render={<Button variant="quiet" size="icon" />}
                  aria-label={`Rename ${source.inputName}`}
                  title="Rename shared source"
                >
                  <Pencil size={14} />
                </PopoverTrigger>
                <PopoverPanel title="Rename source" width={300}>
                  <div {...stylex.props(styles.popoverBody)}>
                    <Field label="Source name">
                      <Input
                        value={name}
                        maxLength={200}
                        disabled={busy || staleName}
                        onChange={(event) =>
                          setName({
                            expected: source.inputName,
                            value: event.target.value,
                          })
                        }
                      />
                    </Field>
                    {staleName ? (
                      <>
                        <Text size="small" tone="warning" role="alert">
                          This source was renamed. Review its new name before
                          editing.
                        </Text>
                        <Button size="small" onClick={() => setName(null)}>
                          Discard edit and reload
                        </Button>
                      </>
                    ) : (
                      <Text size="small" tone="muted">
                        Updates this name in every scene and overlay.
                      </Text>
                    )}
                    <Button
                      size="small"
                      disabled={
                        busy ||
                        staleName ||
                        !name.trim() ||
                        name.trim() === source.inputName
                      }
                      onClick={() =>
                        void rename(name.trim()).then((ok) => {
                          if (ok) setName(null);
                        })
                      }
                    >
                      Rename everywhere
                    </Button>
                  </div>
                </PopoverPanel>
              </Popover>
              <Button
                size="small"
                disabled={busy || !source.configurable}
                title={
                  source.configurable
                    ? "Configure shared source"
                    : "Settings unavailable for this source type"
                }
                aria-expanded={content === "configure"}
                onClick={() => toggle("configure")}
              >
                <SlidersHorizontal size={14} /> Configure
              </Button>
            </>
          )}
          <Button
            size="small"
            disabled={busy}
            aria-expanded={content === "filters"}
            onClick={() => toggle("filters")}
          >
            <Sparkles size={14} /> Filters
          </Button>
        </div>
        <ChevronRight
          size={16}
          {...stylex.props(
            styles.sourceTileChevron,
            expanded && styles.sourceTileChevronOpen,
          )}
        />
      </div>
      <CollapsiblePanel>
        <div hidden={content !== "scenes"}>
          <div {...stylex.props(styles.sourceScenes)}>
            {controls.catalog?.currentSceneUuid && (
              <Text size="small" tone="muted">
                {managedOverlay
                  ? "Show or hide the overlay here. To place it in another scene, open Built-in scene output in Overlays."
                  : source.placements.length &&
                      source.placements.every((placement) => !placement.enabled)
                    ? "Hidden. Test the signal, then select a scene to enable this source. The current scene updates immediately."
                    : "Choose where this source appears. The current scene updates immediately."}
              </Text>
            )}
            {controls.catalog?.scenes.map((item) => {
              const placements = source.placements.filter(
                (p) => !p.group && p.sceneUuid === item.value,
              );
              const enabled = placements.filter((p) => p.enabled).length;
              return (
                <div key={item.value} {...stylex.props(styles.summary)}>
                  <CheckboxField
                    disabled={
                      busy || (managedOverlay && placements.length === 0)
                    }
                    label={item.label}
                    checked={enabled > 0}
                    indeterminate={enabled > 0 && enabled < placements.length}
                    onCheckedChange={(enabled) =>
                      void scene(item.value, enabled)
                    }
                  />
                  {item.value === controls.catalog?.currentSceneUuid && (
                    <Text size="small" tone="muted">
                      Current
                    </Text>
                  )}
                  {!managedOverlay &&
                    placements.map((placement, index) => (
                      <PlacementEditor
                        key={JSON.stringify([
                          placement.sceneItemId,
                          source.inputName,
                          item.label,
                        ])}
                        source={source}
                        placement={placement}
                        controls={controls}
                        index={placements.length > 1 ? index + 1 : undefined}
                      />
                    ))}
                </div>
              );
            })}
            {!managedOverlay && source.placements.length === 0 && (
              <RemoveSource source={source} controls={controls} />
            )}
            {source.placements
              .filter((p) => p.group)
              .map((p) => (
                <CheckboxField
                  key={`${p.sceneUuid}:${p.sceneItemId}`}
                  disabled={busy}
                  label={`${p.sceneName} (group)`}
                  checked={p.enabled}
                  onCheckedChange={(enabled) => void placement(p, enabled)}
                />
              ))}
            {active && content === "scenes" && (
              <SourceCheck
                source={source}
                client={client}
                disabled={busy}
                activeTest={activeTest}
                onTest={onTest}
              />
            )}
          </div>
        </div>
        <div
          hidden={content !== "configure"}
          {...stylex.props(styles.sourceEditor)}
        >
          {!managedOverlay && visited.configure && (
            <ObsSourceEditor
              presentation="embedded"
              client={client}
              sourceToEdit={source}
              disabled={busy}
              onClose={close}
            />
          )}
        </div>
        <div
          hidden={content !== "filters"}
          {...stylex.props(styles.sourceEditor)}
        >
          {visited.filters && (
            <SourceFiltersEditor
              presentation="embedded"
              client={client}
              source={source}
              disabled={busy}
              onClose={close}
            />
          )}
        </div>
      </CollapsiblePanel>
    </Collapsible>
  );
}
