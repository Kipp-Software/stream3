import type { BuiltInOverlayTemplate, StudioLink } from "@stream3/contracts";
import { StatusRegion } from "../ui/StatusRegion";
import { useProduction } from "../live/useProduction";
import { ObsRefreshProvider, useObsRefresh } from "../live/ObsRefresh";
import { Notifications, useNotice } from "../ui/Notifications";
import { PublicationStatus, PublishButton } from "../editor/PublicationStatus";
import { OverlayLibrary } from "../overlays/OverlayLibrary";
const loadConnectionsPage = () =>
  import("../connections/ConnectionsPage").then((module) => ({
    default: module.ConnectionsPage,
  }));
const ConnectionsPage = lazy(loadConnectionsPage);
const loadSettingsPage = () =>
  import("./SettingsPage").then((module) => ({ default: module.SettingsPage }));
const SettingsPage = lazy(loadSettingsPage);
import { OverlayToolbar } from "../editor/OverlayToolbar";
import type { DraftAlertPlayback } from "../alerts/draft-alert";
import { workspaceStyles as shellStyles } from "../ui/workspace.styles";
import { TitleBar } from "./TitleBar";
import { WorkspaceJump } from "./WorkspaceJump";
import { Home } from "./Home";
import { setupStorageKey } from "./setup";
import { useWorkspacePreferences } from "./preferences";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/Menu";
import {
  currentPage,
  studioLinkLabel,
  workspaceNavigation,
  integrations,
  settings,
  type Destination,
  type Page,
} from "./navigation";
import type { AutomationTarget } from "../automation/Workspace";
import type { ConnectionTarget } from "../connections/ConnectionsPage";
import type { DestinationTarget } from "../live/BroadcastDestinations";
import { WorkspaceSidebar } from "./WorkspaceSidebar";
import { NavigationButton } from "../ui/NavigationButton";
import { PanelTabs } from "../ui/PanelTabs";
import { Text } from "../ui/Text";
import { Input, PasswordInput } from "../ui/Field";
import { StatusDot } from "../ui/StatusDot";
import { Spinner } from "../ui/Spinner";
import { useLocalAction } from "../ui/useLocalAction";
import { LoadingSpinner } from "../ui/LoadingSpinner";
import * as stylex from "@stylexjs/stylex";
import { space } from "../ui/tokens.stylex";
import { Button, IconButton } from "../ui/Button";
import {
  useEffectEvent,
  useLayoutEffect,
  lazy,
  Suspense,
  useState,
  useEffect,
  useRef,
} from "react";

import { useNavigate, useRouterState } from "@tanstack/react-router";
import {
  Monitor,
  Smartphone,
  ArrowUpRight,
  Download,
  Upload,
  Pin,
  Sun,
  Moon,
  Undo2,
  X,
  Link as LinkIcon,
  Ellipsis,
  CheckCheck,
} from "lucide-react";
import { useWorkspaceClient, workspaceClient } from "./useWorkspaceClient";
import {
  assetSource,
  overlayHasObsSources,
  layerLocked,
  layerVisible,
  publicationGoalProblem,
  validateOverlay,
  selectionLayers,
  selectionBounds,
  type ApiPath,
  type ApiInput,
  type ApiOutput,
  type Activity,
  type Overlay,
  type LayerPatch,
  layerLimits,
  type OverlayLayer,
  type RevisionSummary,
} from "@stream3/contracts";
const LiveDashboard = lazy(() =>
  import("../live/LiveDashboard").then((module) => ({
    default: module.LiveWorkspace,
  })),
);
const loadAutomations = () =>
  import("../automation/Workspace").then((module) => ({
    default: module.Automations,
  }));
const Automations = lazy(loadAutomations);
const loadPlugins = () =>
  import("../plugins/Plugins").then((module) => ({ default: module.Plugins }));
const Plugins = lazy(loadPlugins);
import { createEditorPluginProjection } from "../editor/plugin-projection";
const LayerProperties = lazy(() =>
  import("../editor/ConnectedLayerProperties").then((module) => ({
    default: module.LayerProperties,
  })),
);
const LayerPreviewDialog = lazy(() =>
  import("../editor/LayerPreviewDialog").then((module) => ({
    default: module.LayerPreviewDialog,
  })),
);
import {
  createEditorNavigation,
  draftView,
  editorViewFor,
  type EditorView,
} from "../editor/navigation";
import { writeDocument } from "../editor/document-write";
import {
  insertLayer,
  layerEdit,
  patchEditorLayer,
  setEditorItemFlag,
  type CanvasMenuTarget,
} from "../editor/edit-commands";
import {
  cssDraftKeys,
  readCssDraft,
  selectUnfinishedLayerCss,
  unfinishedCssDraft,
  useUnfinishedLayerCss,
} from "../editor/css-draft-recovery";
import { sameDesign } from "../editor/draft-state";
import { useDraftSession } from "../editor/useDraftSession";
import { AssetLibrary } from "../editor/AssetLibrary";
import { OverlayDetailsDialog } from "../overlays/OverlayDetailsDialog";
import { DeferredWorkspace } from "../ui/DeferredWorkspace";
import { VersionBrowser } from "../editor/VersionBrowser";
import { useEditorKeyboard } from "../editor/useEditorKeyboard";
import { useEditorSelection } from "../editor/useEditorSelection";
import { AddLayerMenu, LayerList } from "../editor/LayerPanel";
import {
  createEditorLayer,
  createPluginLayer,
  type LayerChoice,
} from "../editor/layer-catalog";
import {
  CanvasContextMenu,
  type CanvasMenuAction,
} from "../editor/CanvasContextMenu";
import { GroupProperties } from "../editor/GroupProperties";
import {
  createOverlayGroup,
  ungroupOverlay,
  editOverlayGroup,
  removeOverlayItems,
  duplicateOverlayItems,
  reorderOverlayItems,
  transformOverlayItems,
} from "../editor/group-actions";
import type { SourceSize } from "../editor/obs-source-preview";
import { EditorCanvas } from "../editor/EditorCanvas";

import { hasOpenDialog } from "../ui/Dialog";
import { OverlayOutputDialog } from "../overlays/OverlayOutputDialog";
import { CreateOverlayDialog } from "../overlays/CreateOverlayDialog";

import { applyTheme } from "../ui/theme";
import { UseInObsDialog } from "../overlays/UseInObsDialog";
import { selectStudioShell, selectHostState } from "../state/host-projection";
import { useHostState } from "../state/useHostState";
const workspaceLoaders: Partial<Record<Page, () => Promise<unknown>>> = {
  connections: loadConnectionsPage,
  apps: loadPlugins,
  devices: loadPlugins,
  settings: loadSettingsPage,
  automations: loadAutomations,
};
function preloadWorkspace(page: Page) {
  void workspaceLoaders[page]?.().catch(() => {});
}
export function Workspace() {
  return (
    <Notifications>
      <ObsRefreshProvider>
        <WorkspaceContent />
      </ObsRefreshProvider>
    </Notifications>
  );
}

function WorkspaceContent() {
  const obsRefresh = useObsRefresh();
  const [connectionTarget, setConnectionTarget] = useState<ConnectionTarget>();
  const [destinationTarget, setDestinationTarget] =
    useState<DestinationTarget>();
  const [automationTarget, setAutomationTarget] = useState<AutomationTarget>();
  const [jump, setJump] = useState(false);
  const [sourceSizes, setSourceSizes] = useState<Record<string, SourceSize>>(
    {},
  );
  const setNotice = useNotice();
  const navigate = useNavigate();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const page = currentPage(path);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState("");
  const [refreshingObs, setRefreshingObs] = useState(false);
  const obsRefreshPending = useRef(false);
  const {
    client,
    setClient,
    loading: locatingHost,
    refreshDesktop,
  } = useWorkspaceClient(setError);
  const mainRef = useRef<HTMLElement>(null);
  const [selectedOverlayId, setSelectedOverlayId] = useState<string>();
  const connection = useHostState(
    client,
    selectedOverlayId,
    page === "studio" ? selectStudioShell : selectHostState,
  );
  const state = connection.data;
  const online = connection.status === "ready";
  const [previousInputs, setPreviousInputs] = useState<
    readonly unknown[] | null
  >(null);
  if (previousInputs === null || !Object.is(previousInputs[0], client)) {
    setPreviousInputs([client]);
    setSelectedOverlayId(undefined);
  }
  const hostId = state?.hostId;
  const controls = useWorkspacePreferences(hostId);
  const onAir = Boolean(
    state?.obs.streaming ||
    state?.obs.recording ||
    state?.obs.replayActive ||
    (state?.multistream?.session.state ?? "idle") !== "idle",
  );
  const sidebar = workspaceNavigation(controls.preferences, page, onAir);
  const restoreSelection = useEffectEvent(() => {
    if (!state || selectedOverlayId) return;
    const saved = sessionStorage.getItem(
      `stream3-selected-overlay:${state.hostId}`,
    );
    setSelectedOverlayId(
      saved && state.overlays.some((item) => item.id === saved)
        ? saved
        : state.overlay.id,
    );
  });
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- Restore this host’s selection from external session storage after connection, not from render-time props.
    restoreSelection();
  }, [hostId, client]);
  useEffect(() => {
    if (hostId && selectedOverlayId)
      sessionStorage.setItem(
        `stream3-selected-overlay:${hostId}`,
        selectedOverlayId,
      );
  }, [hostId, selectedOverlayId]);
  const draftSession = useDraftSession(
    state?.hostId,
    state?.overlay,
    state?.revision ?? 0,
  );
  const draft = draftSession.draft,
    draftBase = draftSession.baseRevision;
  const pending = draftSession.pending;
  const [focusField, setFocusField] = useState(0);
  const [focused, setFocused] = useState<{
    hostId: string;
    overlay: Overlay;
    layer: OverlayLayer;
  }>();
  const [staleClient, setStaleClient] = useState<typeof client>(null);
  const stale = !!client && client === staleClient;
  const [theme, setTheme] = useState(
      localStorage.getItem("stream3-theme") || "dark",
    ),
    [side, setSide] = useState(
      () => localStorage.getItem("stream3-sidebar") !== "collapsed",
    ),
    [inspector, setInspector] = useState<
      "layers" | "properties" | "versions" | "assets"
    >("layers");
  const [manualToken, setManualToken] = useState("");
  useEffect(() => {
    if (!hostId) return;
    const handler = (e: KeyboardEvent) => {
      if (
        !(e.metaKey || e.ctrlKey) ||
        e.altKey ||
        e.shiftKey ||
        e.key.toLowerCase() !== "k" ||
        e.defaultPrevented ||
        e.isComposing ||
        e.repeat ||
        (e.target instanceof Element &&
          e.target.closest('.cm-editor, [contenteditable="true"]')) ||
        hasOpenDialog() ||
        document.querySelector('[role="menu"]')
      )
        return;
      e.preventDefault();
      setJump(true);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [hostId]);
  const importRef = useRef<HTMLInputElement>(null);
  const [viewState, setViewState] = useState<EditorView>(draftView);
  const [navigation] = useState(createEditorNavigation);
  const [previousInputs1, setPreviousInputs1] = useState<
    readonly unknown[] | null
  >(null);
  if (
    previousInputs1 === null ||
    !Object.is(previousInputs1[0], navigation) ||
    !Object.is(previousInputs1[1], client)
  ) {
    setPreviousInputs1([navigation, client]);
    setViewState(draftView);
  }
  useEffect(() => {
    return () => navigation.cancel();
  }, [navigation, client]);
  const view = editorViewFor(
    viewState,
    state?.overlay.id,
    draftSession.conflict,
  );
  if (!draftSession.conflict && viewState.type === "saved")
    setViewState(draftView);
  const viewedVersion = view.type === "version" ? view.version : null;
  const showSaved = view.type === "saved";
  const loadingVersion = viewState.type === "loading-version";
  const showDraft = () => {
    navigation.cancel();
    setViewState(draftView);
  };
  const [libraryView, setLibraryView] = useState("active");
  const [creatingOverlay, setCreatingOverlay] =
    useState<BuiltInOverlayTemplate | null>(null);
  const [managingOverlay, setManagingOverlay] = useState<string | null>(null);
  const current =
    viewedVersion?.overlay ||
    (showSaved ? state?.overlay : draft) ||
    draftSession.saved;
  const { selected, selectedItems, setSelected, setSelectedItems, selectItem } =
    useEditorSelection(current);
  const [projectPlugins] = useState(createEditorPluginProjection);
  const editorPluginData = projectPlugins(
    current,
    state?.overlay,
    state?.pluginData,
  );
  const chatOrigin = client?.session.url.replace(/\/$/, "") ?? "";
  const selectedDocument = state?.overlays.find(
    (overlay) => overlay.id === state.overlay.id,
  );
  const inactiveDesign = !!(
    selectedDocument?.archived || selectedDocument?.trashed
  );
  const readOnly = Boolean(
    viewedVersion || inactiveDesign || showSaved || loadingVersion,
  );
  // A ready connection can still show the previous document while it restores
  // the session selection or waits for the requested overlay's first snapshot.
  const selectingOverlay =
    !selectedOverlayId || state?.overlay.id !== selectedOverlayId;
  const editingDisabled =
    readOnly || Boolean(busy) || !online || selectingOverlay || stale;
  const latestVersion = state?.history[0];
  const [outputTarget, setOutputTarget] = useState<{
    hostId: string;
    overlayId: string;
    kind: "native" | "browser";
  }>();
  const outputKind =
    !selectingOverlay &&
    outputTarget?.hostId === hostId &&
    outputTarget?.overlayId === selectedOverlayId
      ? outputTarget.kind
      : undefined;
  if (outputTarget && !outputKind) setOutputTarget(undefined);
  function openOutput(kind: "native" | "browser", overlayId: string) {
    if (!hostId || selectingOverlay || selectedOverlayId !== overlayId) return;
    setError("");
    setOutputTarget({ hostId, overlayId, kind });
  }
  const publishedSources =
    state?.output.published && overlayHasObsSources(state.output.published);
  const needsProduction =
    online &&
    !stale &&
    state?.obs.connected === false &&
    (outputKind === "native" ||
      (page === "studio" &&
        !selectingOverlay &&
        current?.id === selectedOverlayId &&
        overlayHasObsSources(current)));
  useProduction(client, needsProduction, setError);
  const engineStatus = state?.obs.connected
    ? "Engine running"
    : !online || state?.obs.error
      ? "Engine offline"
      : refreshingObs || page === "live" || needsProduction
        ? "Engine starting"
        : "Engine idle";
  const engineAction = state?.obs.connected
    ? "Refresh engine"
    : state?.obs.error
      ? "Retry engine"
      : "Start engine";
  const draftChanged =
    !state?.output?.published ||
    JSON.stringify(draft || draftSession.saved) !==
      JSON.stringify(state.output.published);
  const publishedCurrent = Boolean(
    state?.output?.version && latestVersion?.version === state.output.version,
  );
  const [snapping, setSnapping] = useState(true),
    [grid, setGrid] = useState(false),
    [playing, setPlaying] = useState(false),
    [replay, setReplay] = useState(0),
    [previewTarget, setPreviewTarget] = useState<
      | { type: "layer"; id: string }
      | { type: "test"; playback: DraftAlertPlayback }
    >();
  const previewLayer =
    previewTarget?.type === "layer" ? previewTarget.id : undefined;
  const draftTest =
    previewTarget?.type === "test" ? previewTarget.playback : undefined;
  if (
    draftTest &&
    (!playing ||
      draftTest.draft !== current ||
      page !== "studio" ||
      editingDisabled)
  ) {
    setPreviewTarget(undefined);
    setPlaying(false);
  }
  function replayLayer(id: string) {
    setPreviewTarget({ type: "layer", id });
    setPlaying(true);
    setReplay((value) => value + 1);
  }
  const [alertPreview, setAlertPreview] = useState<{
    overlayId: string;
    layerId: string;
    event: Activity;
  } | null>(null);
  const previewChatActive =
    page === "studio" &&
    playing &&
    !draftTest &&
    !!current?.layers.some(
      (layer) =>
        layer.kind === "chat" &&
        layerVisible(current, layer) &&
        layer.chat?.platforms.includes("twitch") &&
        (!previewLayer ||
          previewLayer === layer.id ||
          previewLayer === layer.groupId),
    );
  const [canvasMenu, setCanvasMenu] = useState<CanvasMenuTarget | null>(null);
  const [menuContext, setMenuContext] = useState([
    page,
    current?.id,
    viewedVersion,
  ]);
  if (
    menuContext[0] !== page ||
    menuContext[1] !== current?.id ||
    menuContext[2] !== viewedVersion
  ) {
    setMenuContext([page, current?.id, viewedVersion]);
    setCanvasMenu(null);
  }
  const selectedLayer = current?.layers.find((l) => l.id === selected);
  const selection = current ? selectionLayers(current, selectedItems) : [];
  const selectedGroup = current?.groups?.find((g) => g.id === selected);
  const selectionLocked =
    !!current && selection.some((l) => layerLocked(current, l));
  const dirty = Boolean(draft || pending);
  const invalidGoal = current && publicationGoalProblem(current);
  const unfinishedCss = useUnfinishedLayerCss(
    hostId,
    draft ?? draftSession.saved,
  );
  if (
    focused &&
    (focused.hostId !== hostId ||
      focused.overlay.id !== current?.id ||
      page !== "studio" ||
      readOnly)
  ) {
    setFocused(undefined);
  }
  const previewUnavailable =
    draftSession.conflict || draftSession.otherWindow
      ? "Resolve the draft conflict before editing this layer."
      : pending && pending.layerId === selectedLayer?.id
        ? "Finish the pending input before opening the preview."
        : unfinishedCss && unfinishedCss.id === selectedLayer?.id
          ? "Finish the CSS edit before opening the preview."
          : undefined;
  const go = (p: Page) => {
    if (page !== p) void navigate({ to: p === "home" ? "/" : `/${p}` });
  };
  function openConnection(target: ConnectionTarget) {
    setConnectionTarget(target);
    go("connections");
  }
  function openAutomation(target: AutomationTarget) {
    setAutomationTarget(target);
    go("automations");
  }
  const [pluginLink, setPluginLink] =
    useState<Extract<StudioLink, { page: "devices" | "apps" }>>();
  const [waiting, setWaiting] = useState<StudioLink>();
  const canNavigate = online && !!state?.output && !busy && !stale;
  function followLink(link: StudioLink) {
    setWaiting(undefined);
    switch (link.page) {
      case "connections":
        if (link.target) setConnectionTarget(link.target);
        break;
      case "automations":
        if (link.target) setAutomationTarget(link.target);
        break;
      case "apps":
      case "devices":
        setPluginLink(link);
        break;
    }
    go(link.page);
  }
  const receiveLink = useEffectEvent((link: StudioLink) => {
    const editing = document.activeElement?.matches(
      'input,textarea,[contenteditable="true"]',
    );
    if (
      editing ||
      hasOpenDialog() ||
      (page === "studio" && (dirty || unfinishedCss)) ||
      onAir
    ) {
      setWaiting(link);
      return;
    }
    followLink(link);
  });
  useEffect(() => {
    if (canNavigate)
      return window.stream3?.onStudioLink?.((link) => receiveLink(link));
  }, [canNavigate]);
  function newOverlay(template: BuiltInOverlayTemplate) {
    setError("");
    setCreatingOverlay(template);
  }
  useEffect(() => {
    applyTheme(theme);
    void window.stream3?.setTitleTheme?.(theme === "light" ? "light" : "dark");
    localStorage.setItem("stream3-theme", theme);
  }, [theme]);
  async function action<P extends ApiPath>(
    _label: string,
    path: P,
    body: ApiInput<P>,
  ): Promise<ApiOutput<P> | undefined> {
    if (!client) return;
    setError("");
    try {
      const result = await client.request(path, body);
      try {
        await connection.runtime?.refresh();
      } catch {
        setStaleClient(client);
      }
      return result;
    } catch (e) {
      setError((e as Error).message);
    }
  }
  // Only operations that replace or acknowledge the open design lock editing.
  async function editorAction<
    P extends
      | "/api/design/import"
      | "/api/overlay/create"
      | "/api/overlay/archive"
      | "/api/overlay/recover",
  >(label: string, path: P, body: ApiInput<P>) {
    setBusy(label);
    try {
      return await action(label, path, body);
    } finally {
      setBusy("");
    }
  }
  const { run: exportAction, pending: exporting } = useLocalAction(action);
  const commit = (next: Overlay) => {
    if (!state || editingDisabled || !current || next === current) return;
    draftSession.edit(next);
  };
  const undo = (redo = false) => {
    if (!state || editingDisabled || !current) return;
    draftSession.undo(redo);
  };
  const canInsert =
    !!current && !editingDisabled && current.layers.length < layerLimits.count;
  const insert = (layer: OverlayLayer, point?: { x: number; y: number }) => {
    if (!current || !canInsert) return false;
    const added = insertLayer(current, layer, point);
    if (!added) return false;
    commit(added.overlay);
    setSelected(added.selected);
    setInspector(added.inspector);
    setCanvasMenu(null);
    return true;
  };
  const addLayer = (kind: LayerChoice, point?: { x: number; y: number }) => {
    insert(createEditorLayer(kind, crypto.randomUUID()), point);
  };
  const duplicate = () => {
    if (!current || editingDisabled) return;
    const result = duplicateOverlayItems(current, selectedItems, () =>
      crypto.randomUUID(),
    );
    if (result.overlay === current) return;
    commit(result.overlay);
    setSelectedItems(result.ids);
  };
  const remove = () => {
    if (!current || editingDisabled) return;
    const next = removeOverlayItems(current, selectedItems);
    if (next !== current) {
      commit(next);
      setSelected("");
    }
  };
  const groupSelection = () => {
    if (!current || editingDisabled) return;
    const id = crypto.randomUUID();
    const next = createOverlayGroup(current, selectedItems, id);
    if (next !== current) {
      commit(next);
      setSelected(id);
      setInspector("layers");
    }
  };
  const ungroupSelection = () => {
    if (!current || editingDisabled) return;
    const next = ungroupOverlay(current, selectedItems);
    if (next !== current) {
      const ids = selection.map((l) => l.id);
      commit(next);
      setSelectedItems(ids);
    }
  };
  const editGroup = (
    id: string,
    patch: Parameters<typeof editOverlayGroup>[2],
  ) => {
    if (current && !editingDisabled)
      commit(editOverlayGroup(current, id, patch));
  };
  const openItemMenu = (id: string, clientX: number, clientY: number) => {
    if (!selectedItems.includes(id)) setSelected(id);
    setCanvasMenu({ type: "item", id, anchor: { clientX, clientY } });
  };
  const performCanvasAction = (action: CanvasMenuAction) => {
    const id = canvasMenu?.type === "item" ? canvasMenu.id : "";
    setCanvasMenu(null);
    if (action === "undo") return undo();
    if (action === "redo") return undo(true);
    if (action === "snap") return setSnapping((value) => !value);
    if (action === "grid") return setGrid((value) => !value);
    if (action === "export") return exportOverlay();
    if (action === "preview") {
      setPreviewTarget(undefined);
      setPlaying((value) => !value);
      return;
    }
    if (action === "group") return groupSelection();
    if (action === "ungroup") return ungroupSelection();
    const target = current?.layers.find((item) => item.id === id);
    const group = current?.groups?.find((item) => item.id === id);
    if (!current || (!target && !group)) return;
    if (action === "properties") {
      setInspector("properties");
    } else if (action === "preview-layer") {
      replayLayer(id);
    } else if (action === "duplicate") duplicate();
    else if (action === "delete") remove();
    else if (action === "hide" || action === "lock") {
      if (editingDisabled) return;
      const key = action === "hide" ? "visible" : "locked";
      const value = !(group?.[key] ?? target?.[key]);
      commit(setEditorItemFlag(current, selectedItems, key, value));
    } else if (action === "center") {
      const bounds = selectionBounds(selection);
      if (bounds)
        commit(
          transformOverlayItems(current, selectedItems, {
            ...bounds,
            x: (current.width - bounds.width) / 2,
            y: (current.height - bounds.height) / 2,
          }),
        );
    } else if (!editingDisabled)
      commit(reorderOverlayItems(current, selectedItems, action));
  };
  useEditorKeyboard({
    page,
    editingDisabled,
    current,
    selection,
    selectedItems,
    selectionLocked,
    save,
    groupSelection,
    ungroupSelection,
    undo,
    duplicate,
    remove,
    setSelected,
    setPlaying,
    setSnapping,
    commit,
  });
  const activeEditor = useRef({ hostId, current, editingDisabled });
  useLayoutEffect(() => {
    activeEditor.current = { hostId, current, editingDisabled };
  }, [hostId, current, editingDisabled]);
  const edit = (id: string, patch: LayerPatch) => {
    const active = activeEditor.current;
    if (
      !state ||
      editingDisabled ||
      !current ||
      active.editingDisabled ||
      active.hostId !== hostId ||
      active.current?.id !== current.id
    )
      return;
    const layer = current.layers.find((candidate) => candidate.id === id);
    if (!layer) return;
    // An asynchronous inspector action can complete after a lock, reorder or deletion.
    const result = patchEditorLayer(active.current, layerEdit(layer, patch));
    if (result.type === "accepted") {
      if (result.overlay !== active.current) draftSession.edit(result.overlay);
    } else setError(result.reason);
  };
  function reviewInput() {
    const issue = pending ?? invalidGoal;
    if (!issue) return;
    showDraft();
    setSelected(issue.layerId);
    setInspector("properties");
    setFocusField((value) => value + 1);
    go("studio");
  }
  async function submitDocument<T>(
    label: string,
    request: () => Promise<T>,
    acknowledge: (receipt: T) => void,
  ) {
    const runtime = connection.runtime;
    if (!client || !runtime || !online || busy || stale || selectingOverlay)
      return;
    setBusy(label);
    setError("");
    try {
      const result = await writeDocument(request, acknowledge, () =>
        runtime.refresh(),
      );
      if (result.type === "rejected") {
        setError(result.reason);
        return;
      }
      if (result.stale) setStaleClient(client);
      if (result.type === "uncertain") {
        setError(
          "The host did not confirm this change. Check the saved draft and publication status before trying again.",
        );
        return;
      }
      return result.receipt;
    } finally {
      setBusy("");
    }
  }
  async function save() {
    return !!(await saveCurrent());
  }
  async function saveCurrent() {
    if (!state || !client || selectingOverlay || stale || draftSession.conflict)
      return;
    if (pending) {
      reviewInput();
      return;
    }
    draftSession.finish();
    if (!draft) return { id: state.overlay.id, revision: state.revision };
    const receipt = await submitDocument(
      "Saving",
      () =>
        client.request("/api/overlay/save", {
          baseRevision: draftBase,
          overlay: draft,
        }),
      ({ id, revision }) => {
        if (id === draft.id) draftSession.acknowledge(draft, revision);
      },
    );
    if (receipt?.id !== draft.id) return;
    setNotice("Draft saved");
    return receipt;
  }
  function clearEditor(clearDraft = true) {
    if (clearDraft) draftSession.clear();
    showDraft();
    setCanvasMenu(null);
    setSelected("");
  }
  async function openOverlay(
    id: string,
    version: RevisionSummary | null = null,
  ) {
    if (!state || !client || busy || !online) return;
    const result = await navigation.open({
      document: {
        loadedId: state.overlay.id,
        requestedId: selectedOverlayId ?? state.overlay.id,
        targetId: id,
      },
      save,
      select: () => {
        setSelectedOverlayId(id);
        if (id !== state.overlay.id) {
          setCanvasMenu(null);
          setSelected("");
          setInspector("layers");
        }
        setViewState(
          version
            ? {
                type: "loading-version",
                overlayId: id,
                version: version.version,
              }
            : draftView,
        );
      },
      read: (signal) =>
        version
          ? client.request(
              "/api/overlay/version",
              { id, version: version.version },
              { signal },
            )
          : Promise.resolve(null),
    });
    if (result.type === "cancelled" || result.signal.aborted) return;
    if (result.type === "failed") {
      setViewState(draftView);
      setError(result.message);
      return;
    }
    setViewState(
      result.value
        ? { type: "version", overlayId: id, version: result.value }
        : draftView,
    );
    go("studio");
    if (version) setInspector("versions");
  }

  async function createOverlay(input: ApiInput<"/api/overlay/create">) {
    try {
      const saved = await saveCurrent();
      if (!saved) return false;
      // Saving the open template may have advanced its revision.
      const { template } = input;
      const result = await editorAction(
        "Creating overlay",
        "/api/overlay/create",
        typeof template === "object" && template.id === saved.id
          ? {
              ...input,
              template: { id: saved.id, baseRevision: saved.revision },
            }
          : input,
      );
      if (!result) return false;
      clearEditor();
      setSelectedOverlayId(result.id);
      setLibraryView("active");
      setInspector("layers");
      go("studio");
      return true;
    } catch (error) {
      setError((error as Error).message);
      return false;
    }
  }
  function canReplaceDraft() {
    if (!draftSession.canReplace()) return false;
    // The storage event that invalidates the CSS selector may still be queued.
    const layer = selectUnfinishedLayerCss(
      hostId,
      draft ?? draftSession.saved,
    )();
    if (!layer) return true;
    setError(
      `Finish the CSS edit for ${layer.name} before publishing or importing.`,
    );
    return false;
  }
  async function publish(confirmedOperationId?: string) {
    if (
      !state ||
      !client ||
      loadingVersion ||
      selectingOverlay ||
      unfinishedCss ||
      pending ||
      invalidGoal ||
      draftSession.otherWindow ||
      inactiveDesign ||
      showSaved ||
      draftSession.conflict ||
      !canReplaceDraft()
    )
      return;
    draftSession.finish();
    const source: ApiInput<"/api/overlay/publish">["source"] = viewedVersion
      ? { type: "version", version: viewedVersion.version }
      : draft
        ? { type: "draft", overlay: draft }
        : { type: "saved" };
    const submitted =
      viewedVersion?.overlay ?? draft ?? draftSession.saved ?? state.overlay;
    const result = await submitDocument(
      "Publishing",
      () =>
        client.request("/api/overlay/publish", {
          id: state.overlay.id,
          ...(confirmedOperationId ? { confirmedOperationId } : {}),
          baseRevision: draftBase,
          source,
        }),
      ({ revision }) =>
        draftSession.acknowledge(
          submitted,
          revision,
          undefined,
          !!viewedVersion,
        ),
    );
    if (result) {
      clearEditor(false);
      setNotice(
        result.type === "queued"
          ? "Publication queued"
          : "This version is already published",
      );
    }
  }
  async function exportOverlay() {
    if (!current || !client) return;
    const bundle = await exportAction("Exporting", "/api/design/export", {
      overlay: current,
    });
    if (!bundle) return;
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `${current.name.toLowerCase().replace(/\W+/g, "-")}.stream3.json`;
    a.click();
    URL.revokeObjectURL(url);
  }
  const nav = ({ id, label, icon: Icon }: Destination, collapsed: boolean) => {
    return (
      <NavigationButton
        key={id}
        collapsed={collapsed}
        selected={page === id}
        label={label}
        icon={<Icon size={16} />}
        onPointerEnter={() => preloadWorkspace(id)}
        onFocus={() => preloadWorkspace(id)}
        onClick={() => go(id)}
      />
    );
  };
  const denied = connection.status === "unauthorized";
  if ((!client && !locatingHost) || denied)
    return (
      <>
        <TitleBar theme={theme} />
        <form
          {...stylex.props(shellStyles.welcome)}
          onSubmit={(event) => {
            event.preventDefault();
            const token = manualToken.trim();
            if (!token) return;
            setError("");
            sessionStorage.setItem("stream3-token", token);
            setClient(workspaceClient(token));
            setManualToken("");
          }}
        >
          <img
            src="/assets/stream3.svg"
            alt=""
            width={48}
            height={48}
            draggable={false}
          />
          <h1 {...stylex.props(shellStyles.welcomeTitle)}>
            {denied ? "Access token rejected" : "Connect to stream3"}
          </h1>
          <p>
            {denied
              ? "Enter the current local access token from your host’s connection.json."
              : "Open stream3 from the desktop app, or paste the local access token from your host’s connection.json."}
          </p>
          {(error || connection.error) && (
            <Text as="p" tone="danger" role="alert">
              {error || connection.error}
            </Text>
          )}
          <PasswordInput
            secretLabel="local access token"
            aria-label="Local access token"
            value={manualToken}
            onChange={(e) => setManualToken(e.target.value)}
            placeholder="Local access token"
          />
          <Button
            type="submit"
            variant="primary"
            disabled={!manualToken.trim()}
          >
            Open workspace <ArrowUpRight size={16} />
          </Button>
          {window.stream3 && (denied || error) && (
            <Button type="button" onClick={refreshDesktop}>
              Reload desktop connection
            </Button>
          )}
        </form>
      </>
    );
  if (!state || !client)
    return (
      <>
        <TitleBar theme={theme} />
        <div {...stylex.props(shellStyles.welcome)}>
          <Spinner />
          <h2 {...stylex.props(shellStyles.welcomeTitle)}>
            Connecting to stream3…
          </h2>
          {(error || connection.error) && (
            <p {...stylex.props(shellStyles.error)}>
              {error || connection.error}
            </p>
          )}
          {client && (
            <Button
              type="button"
              onClick={() => connection.runtime?.reconnect()}
            >
              Reconnect
            </Button>
          )}
        </div>
      </>
    );
  if (!state.overlays || !state.output)
    return (
      <>
        <TitleBar theme={theme} />
        <div {...stylex.props(shellStyles.welcome)}>
          <img
            src="/assets/stream3.svg"
            alt=""
            width={48}
            height={48}
            draggable={false}
          />
          <h2 {...stylex.props(shellStyles.welcomeTitle)}>Restart stream3</h2>
          <p>Restart the local host to load your overlays.</p>
        </div>
      </>
    );
  const pinned = state.overlays.filter(
    (item) => item.pinned && !item.trashed && !item.archived,
  );
  return (
    <div
      {...stylex.props(
        shellStyles.app,
        !side && shellStyles.collapsedSidebarLayout,
      )}
    >
      {focused &&
        current &&
        focused.hostId === state.hostId &&
        focused.overlay.id === current.id && (
          <Suspense fallback={null}>
            <LayerPreviewDialog
              opening={focused.overlay}
              original={focused.layer}
              runtime={connection.runtime}
              pluginData={editorPluginData?.[focused.layer.id]}
              client={client}
              accounts={state.accounts}
              assets={state.assets}
              unavailable={
                previewUnavailable ??
                (editingDisabled
                  ? "Wait for Studio to reconnect before applying."
                  : focused.overlay !== current &&
                      !sameDesign(focused.overlay, current)
                    ? "This draft changed. Close the preview and review the latest draft."
                    : undefined)
              }
              onApply={(next) => {
                if (
                  unfinishedCssDraft(
                    readCssDraft(
                      cssDraftKeys(state.hostId, current.id, focused.layer.id)
                        .scoped,
                    ),
                  )
                ) {
                  throw new Error(
                    "Finish the pending CSS edit before applying.",
                  );
                }
                commit(next);
                setFocused(undefined);
              }}
              onClose={() => setFocused(undefined)}
            />
          </Suspense>
        )}
      {managingOverlay &&
        state.overlays.some((overlay) => overlay.id === managingOverlay) && (
          <OverlayDetailsDialog
            overlay={state.overlays.find(
              (overlay) => overlay.id === managingOverlay,
            )!}
            state={state}
            action={action}
            error={error}
            onClose={() => setManagingOverlay(null)}
            onChanged={(id) => {
              clearEditor();
              if (id) {
                setSelectedOverlayId(id);
                setLibraryView("active");
                go("studio");
              }
            }}
          />
        )}
      {creatingOverlay && (
        <CreateOverlayDialog
          initialTemplate={creatingOverlay}
          overlays={state.overlays}
          onClose={() => setCreatingOverlay(null)}
          onCreate={createOverlay}
          error={error}
        />
      )}
      {outputKind === "browser" && (
        <UseInObsDialog
          key={`${state.hostId}:${state.overlay.id}`}
          client={client}
          online={online && !stale}
          overlay={state.overlay}
          output={state.output}
          onClose={() => setOutputTarget(undefined)}
        />
      )}
      {outputKind === "native" && (
        <OverlayOutputDialog
          key={`${state.hostId}:${state.overlay.id}`}
          online={online && !stale}
          overlay={state.overlay}
          output={state.output}
          obs={state.obs}
          hostId={state.hostId}
          error={error}
          onClose={() => setOutputTarget(undefined)}
          onConnections={() => {
            setOutputTarget(undefined);
            openConnection({ id: "obs" });
          }}
          onRefresh={async () => {
            await client.request("/api/obs/refresh", {});
            await connection.runtime?.refresh();
            return true;
          }}
          onRemovePlacement={async (placement) =>
            Boolean(
              await action(
                "Removing scene placement",
                "/api/obs/remove-placement",
                placement,
              ),
            )
          }
          onDetach={async (source) =>
            Boolean(
              await action(
                "Removing overlay source",
                "/api/obs/detach",
                source,
              ),
            )
          }
          onInstall={(overlayId, sceneName, createScene) =>
            action("Adding overlay to scene", "/api/obs/install", {
              overlayId,
              sceneName,
              createScene,
            })
          }
        />
      )}
      {jump && (
        <WorkspaceJump
          key={state.hostId}
          overlays={state.overlays}
          busy={!!busy || !online || stale}
          go={go}
          openOverlay={openOverlay}
          openConnection={openConnection}
          openAutomation={openAutomation}
          openDevice={(device) => followLink({ page: "devices", device })}
          onClose={() => setJump(false)}
        />
      )}
      <TitleBar
        theme={theme}
        onJump={() => setJump(true)}
        pending={
          waiting && {
            label: "Open " + studioLinkLabel(waiting),
            follow: canNavigate ? () => followLink(waiting) : undefined,
            dismiss: () => setWaiting(undefined),
          }
        }
      >
        <output {...stylex.props(shellStyles.operation)}>
          {!online ? (
            "Reconnecting"
          ) : busy ? (
            <>
              <Spinner size={11} /> {busy}…
            </>
          ) : null}
        </output>
        {(sidebar.showEngine ||
          state.obs.connected ||
          needsProduction ||
          refreshingObs) && (
          <Button
            type="button"
            size="small"
            variant="quiet"
            aria-label={engineAction}
            aria-description={engineStatus}
            title={engineAction}
            loading={refreshingObs}
            disabled={!online || !client}
            xstyle={[shellStyles.obsRefresh, stylex.defaultMarker()]}
            onClick={async () => {
              if (!client || obsRefreshPending.current) return;
              obsRefreshPending.current = true;
              setRefreshingObs(true);
              try {
                setError("");
                await client.request(
                  state.obs.connected
                    ? "/api/obs/refresh"
                    : "/api/obs/reconnect",
                  {},
                );
                await connection.runtime?.refresh();
                await obsRefresh?.refresh();
              } catch (error) {
                setError(
                  error instanceof Error ? error.message : String(error),
                );
              } finally {
                obsRefreshPending.current = false;
                setRefreshingObs(false);
              }
            }}
          >
            <StatusDot tone={state.obs.connected ? "ready" : "muted"} />
            <span
              {...stylex.props(shellStyles.obsRefreshLabels)}
              aria-hidden="true"
            >
              <span {...stylex.props(shellStyles.obsConnectionLabel)}>
                {engineStatus}
              </span>
              <span {...stylex.props(shellStyles.obsRefreshLabel)}>
                {engineAction}
              </span>
            </span>
          </Button>
        )}
        <Button
          type="button"
          size="small"
          onClick={() => openConnection({ id: "remote" })}
        >
          <Smartphone size={15} /> Remote
        </Button>
      </TitleBar>
      <WorkspaceSidebar
        expanded={side}
        onToggle={() => {
          localStorage.setItem(
            "stream3-sidebar",
            side ? "collapsed" : "expanded",
          );
          setSide(!side);
        }}
      >
        {(collapsed, onPopupOpenChange) => (
          <>
            <Button
              type="button"
              size="small"
              xstyle={shellStyles.skipNavigation}
              onClick={() => mainRef.current?.focus()}
            >
              Skip to workspace
            </Button>
            <div {...stylex.props(shellStyles.sidebarContent)}>
              <nav
                aria-label="Workspaces"
                {...stylex.props(shellStyles.section)}
              >
                {sidebar.primary.map((item) => nav(item, collapsed))}
                {sidebar.more.length > 0 && (
                  <Menu onOpenChange={onPopupOpenChange}>
                    <MenuTrigger
                      render={
                        <NavigationButton
                          collapsed={collapsed}
                          label="More workspaces"
                          icon={<Ellipsis size={16} />}
                        />
                      }
                    />
                    <MenuPopup
                      label="More workspaces"
                      side="right"
                      align="start"
                      width={210}
                    >
                      {sidebar.more.map(({ id, icon: Icon, label }) => (
                        <MenuItem key={id} onClick={() => go(id)}>
                          <Icon size={16} />{" "}
                          {id === "live" ? "Live (built-in engine)" : label}
                        </MenuItem>
                      ))}
                    </MenuPopup>
                  </Menu>
                )}
                <div {...stylex.props(shellStyles.separator)} />
                {integrations.map((item) => nav(item, collapsed))}
              </nav>
              {sidebar.pins && page !== "studio" && pinned.length > 0 && (
                <section
                  aria-label="Pinned overlays"
                  {...stylex.props(shellStyles.pins)}
                >
                  <h2
                    {...stylex.props(
                      shellStyles.groupHeading,
                      shellStyles.sidebarText,
                      collapsed && shellStyles.sidebarTextCollapsed,
                    )}
                  >
                    Pinned overlays
                  </h2>
                  {pinned.slice(0, 8).map((item) => (
                    <NavigationButton
                      key={item.id}
                      icon={<Pin size={15} />}
                      label={item.name}
                      collapsed={collapsed}
                      disabled={!!busy || !online || stale}
                      onClick={() => void openOverlay(item.id)}
                    />
                  ))}
                  {pinned.length > 8 && (
                    <NavigationButton
                      collapsed={collapsed}
                      icon={<Pin size={15} />}
                      label="All overlays"
                      onClick={() => go("studio")}
                    />
                  )}
                </section>
              )}
              <div
                hidden={page !== "studio"}
                {...stylex.props(
                  shellStyles.library,
                  page !== "studio" && shellStyles.hidden,
                )}
              >
                <OverlayLibrary
                  onFilterOpenChange={onPopupOpenChange}
                  collapsed={collapsed}
                  libraryView={libraryView}
                  setLibraryView={setLibraryView}
                  state={state}
                  busy={!!busy}
                  online={online}
                  openOverlay={openOverlay}
                  action={action}
                  onCreate={newOverlay}
                  onManage={async (id) => {
                    if (await save()) {
                      setError("");
                      setManagingOverlay(id);
                    }
                  }}
                />
              </div>
            </div>
            <div {...stylex.props(shellStyles.bottom)}>
              <NavigationButton
                label={theme === "dark" ? "Light mode" : "Dark mode"}
                aria-label="Toggle theme"
                title="Toggle theme"
                collapsed={collapsed}
                icon={theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
                onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              />
              {nav(settings, collapsed)}
            </div>
          </>
        )}
      </WorkspaceSidebar>
      <main
        ref={mainRef}
        tabIndex={-1}
        aria-label="Workspace"
        {...stylex.props(shellStyles.main)}
      >
        {error && (
          <div {...stylex.props(shellStyles.errorBanner)} role="alert">
            {error}
            <IconButton
              type="button"
              variant="quiet"
              label="Dismiss error"
              onClick={() => setError("")}
            >
              <X size={14} />
            </IconButton>
          </div>
        )}
        {stale && (
          <div {...stylex.props(shellStyles.banner)} role="alert">
            Refresh the workspace to resume editing.
            <Button
              type="button"
              size="small"
              onClick={async () => {
                try {
                  await connection.runtime?.refresh();
                  setStaleClient(null);
                } catch {
                  setError(
                    "Could not refresh the workspace. Try again when the host is ready.",
                  );
                }
              }}
            >
              Retry refresh
            </Button>
          </div>
        )}
        {!online && (
          <div {...stylex.props(shellStyles.banner)}>
            {connection.status === "incompatible"
              ? connection.error
              : "Reconnecting to the host. Controls are paused."}
            {connection.status === "incompatible" && (
              <Button
                type="button"
                variant="quiet"
                onClick={() => connection.runtime?.reconnect()}
              >
                Reconnect
              </Button>
            )}
          </div>
        )}
        {page === "home" && (
          <Home
            key={state.hostId}
            {...controls}
            onAutomations={() => go("automations")}
            client={client}
            state={state}
            online={online && !stale}
            busy={!!busy}
            onConnect={openConnection}
            onLive={() => go("live")}
            onDestinations={(target) => {
              setDestinationTarget(target);
              go("live");
            }}
            onOverlays={() => go("studio")}
            onOpen={openOverlay}
            onCreate={() => newOverlay("blank")}
          />
        )}
        {page === "studio" && (
          <div {...stylex.props(shellStyles.studio)}>
            <section {...stylex.props(shellStyles.workspace)}>
              <OverlayToolbar
                canUndo={!readOnly && draftSession.canUndo}
                canRedo={!readOnly && draftSession.canRedo}
                undo={undo}
                snapping={snapping}
                setSnapping={setSnapping}
                grid={grid}
                setGrid={setGrid}
                playing={playing}
                setPlaying={(next) => {
                  setPreviewTarget(undefined);
                  setPlaying(next);
                }}
                previewChatActive={previewChatActive}
              >
                <div
                  {...stylex.props(shellStyles.overlayStatus)}
                  aria-live="polite"
                >
                  <LoadingSpinner
                    loading={selectingOverlay}
                    label="Loading overlay"
                  />
                  <StatusDot
                    tone={
                      !readOnly && !dirty && !draftChanged && publishedCurrent
                        ? "ready"
                        : "warning"
                    }
                  />
                  <span
                    {...stylex.props(shellStyles.overlayName)}
                    title={current?.name ?? state.overlay.name}
                  >
                    {current?.name ?? state.overlay.name}
                  </span>
                  <Text as="span" size="small" tone="muted">
                    {viewedVersion
                      ? `Version ${viewedVersion.version}`
                      : showSaved
                        ? "Saved draft"
                        : dirty || draftChanged || !publishedCurrent
                          ? "Draft"
                          : `Published v${state.output.version}`}
                  </Text>
                </div>
              </OverlayToolbar>
              {(draftSession.recovered ||
                draftSession.conflict ||
                draftSession.error) && (
                <StatusRegion xstyle={shellStyles.recovery}>
                  <span>
                    {draftSession.error ||
                      (draftSession.conflict
                        ? "The saved draft changed. Compare it with your edits before replacing it."
                        : "Recovered your unfinished edits from this device.")}
                  </span>
                  {draftSession.conflict && (
                    <>
                      <Button
                        type="button"
                        onClick={() => {
                          navigation.cancel();
                          setViewState(
                            showSaved
                              ? draftView
                              : { type: "saved", overlayId: state.overlay.id },
                          );
                        }}
                      >
                        {showSaved ? "View my edits" : "View saved draft"}
                      </Button>
                      <Button
                        type="button"
                        onClick={() => draftSession.rebase()}
                      >
                        Keep my edits
                      </Button>
                    </>
                  )}
                  {draftSession.otherWindow ? (
                    <Button
                      type="button"
                      disabled={!!busy || stale || selectingOverlay}
                      onClick={() => {
                        draftSession.reloadRecovery();
                        showDraft();
                      }}
                    >
                      {dirty
                        ? "Discard my edits and reload recovery"
                        : "Reload recovery"}
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      disabled={!!busy || stale || selectingOverlay}
                      onClick={() => draftSession.clear()}
                    >
                      Discard recovery
                    </Button>
                  )}
                </StatusRegion>
              )}
              <div {...stylex.props(shellStyles.canvas)}>
                {current && (
                  <EditorCanvas
                    pauseSourcePreviews={focused?.layer.kind === "obs-source"}
                    onSourceSizes={setSourceSizes}
                    onSourceFraming={(id, framing) => {
                      const layer = current.layers.find(
                        (layer) => layer.id === id,
                      );
                      if (layer?.kind === "obs-source")
                        edit(id, {
                          obsSource: { ...layer.obsSource, framing },
                        });
                    }}
                    client={client}
                    overlay={current}
                    pluginData={editorPluginData}
                    runtime={connection.runtime}
                    token={client.session.token}
                    previewChatActive={previewChatActive}
                    assetOrigin={chatOrigin}
                    selected={selected}
                    selection={selectedItems}
                    onContextMenu={(target) => {
                      if (target.type === "canvas") {
                        setCanvasMenu(target);
                        return;
                      }
                      const layer = current.layers.find(
                        (l) => l.id === target.id,
                      );
                      openItemMenu(
                        layer?.groupId ?? target.id,
                        target.anchor.clientX,
                        target.anchor.clientY,
                      );
                    }}
                    editing={!editingDisabled}
                    controlledPlayback
                    onSelect={(id, additive, individual, preserve) => {
                      const layer = current.layers.find((l) => l.id === id);
                      const item = individual ? id : (layer?.groupId ?? id);
                      if (!preserve) selectItem(item, additive);
                      if (!additive && !preserve && inspector !== "layers")
                        setInspector("properties");
                    }}
                    snapping={snapping}
                    grid={grid}
                    playing={playing}
                    replay={replay}
                    previewLayer={previewLayer}
                    draftTest={draftTest}
                    previewEvent={
                      alertPreview?.overlayId === current.id
                        ? alertPreview
                        : undefined
                    }
                    onGestureStart={() => {
                      draftSession.begin();
                    }}
                    onGestureEnd={() => {
                      draftSession.end();
                    }}
                    onChange={(id, box) => edit(id, box)}
                    onTransform={(ids, box, source) =>
                      commit(transformOverlayItems(source, ids, box))
                    }
                  />
                )}
                {current && canvasMenu && (
                  <CanvasContextMenu
                    target={canvasMenu}
                    overlay={current}
                    disabled={editingDisabled}
                    canUndo={!!draftSession.canUndo}
                    canRedo={!!draftSession.canRedo}
                    snapping={snapping}
                    grid={grid}
                    playing={playing}
                    selection={selectedItems}
                    onClose={() => setCanvasMenu(null)}
                    onAction={performCanvasAction}
                    onAdd={(kind) => {
                      if (canvasMenu.type === "canvas")
                        addLayer(kind, canvasMenu.point);
                    }}
                  />
                )}
                <div {...stylex.props(shellStyles.canvasFooter)}>
                  <span {...stylex.props(shellStyles.inline)}>
                    <CheckCheck size={13} />
                    {state.output.version
                      ? `Published | v${state.output.version}`
                      : "Not published"}
                  </span>
                  <span {...stylex.props(shellStyles.spacer)} />
                  <Button
                    type="button"
                    variant={publishedSources ? "secondary" : "quiet"}
                    size="small"
                    title="Place this overlay in a scene using the built-in engine"
                    disabled={selectingOverlay}
                    onClick={() => openOutput("native", state.overlay.id)}
                  >
                    <Monitor size={13} /> Built-in scene output
                  </Button>
                  <Button
                    type="button"
                    variant={
                      controls.preferences?.includes("obs-studio")
                        ? "secondary"
                        : "quiet"
                    }
                    size="small"
                    title="Set up a graphics-only Browser Source in OBS Studio"
                    disabled={selectingOverlay}
                    onClick={() => openOutput("browser", state.overlay.id)}
                  >
                    <LinkIcon size={13} /> Use in OBS
                  </Button>
                </div>
              </div>
              {inactiveDesign && (
                <div {...stylex.props(shellStyles.versionPreview)}>
                  <span>
                    {selectedDocument?.trashed
                      ? state.output.published
                        ? "In trash | published output is still live"
                        : "In trash | output is off"
                      : state.output.published
                        ? "Archived | published output stays live"
                        : "Archived | not published"}
                  </span>
                  <Button
                    type="button"
                    disabled={!!busy || !online}
                    onClick={async () => {
                      const revision = {
                        id: state.overlay.id,
                        baseRevision: state.revision,
                      };
                      const restored = selectedDocument?.trashed
                        ? await editorAction(
                            "Restoring",
                            "/api/overlay/recover",
                            revision,
                          )
                        : await editorAction(
                            "Restoring",
                            "/api/overlay/archive",
                            { ...revision, archived: false },
                          );
                      if (restored) setLibraryView("active");
                    }}
                  >
                    Restore design
                  </Button>
                </div>
              )}
              {loadingVersion && (
                <StatusRegion xstyle={shellStyles.versionPreview}>
                  <Spinner /> Loading version…
                  <Button
                    type="button"
                    variant="quiet"
                    size="small"
                    onClick={showDraft}
                  >
                    Cancel
                  </Button>
                </StatusRegion>
              )}
              {viewedVersion && (
                <div {...stylex.props(shellStyles.versionPreview)}>
                  <span>
                    Viewing version {viewedVersion.version} |{" "}
                    {new Date(viewedVersion.createdAt).toLocaleString()}
                  </span>
                  <Button
                    type="button"
                    variant="quiet"
                    size="small"
                    disabled={!!busy}
                    onClick={showDraft}
                  >
                    Back to draft
                  </Button>
                </div>
              )}
            </section>
            <aside data-inspector {...stylex.props(shellStyles.inspector)}>
              <PanelTabs
                label="Inspector"
                value={inspector}
                onValueChange={setInspector}
                options={[
                  { value: "layers", label: "Layers" },
                  { value: "properties", label: "Properties" },
                  {
                    value: "versions",
                    label: "Versions",
                    title: "View all published versions",
                  },
                  { value: "assets", label: "Assets" },
                ]}
                panelStyle={documentStyles.inspectorPanel}
                actions={
                  <AddLayerMenu disabled={!canInsert} onAdd={addLayer} />
                }
              >
                {inspector === "assets" ? (
                  <AssetLibrary
                    client={client}
                    overlayId={state.overlay.id}
                    assets={state.assets ?? []}
                    disabled={editingDisabled}
                    refresh={() =>
                      connection.runtime?.refresh() ?? Promise.resolve()
                    }
                    onUse={(asset) => {
                      if (!canInsert) return;
                      const layer = {
                        ...createEditorLayer(
                          asset.kind === "image" ? "image" : "text",
                          crypto.randomUUID(),
                        ),
                        name: asset.name,
                        ...(asset.kind === "image"
                          ? { source: assetSource(asset.id) }
                          : { fontAsset: asset.id }),
                      };
                      insert(layer);
                    }}
                  />
                ) : inspector === "versions" ? (
                  <VersionBrowser
                    key={state.overlay.id}
                    client={client}
                    overlayId={state.overlay.id}
                    nextCursor={state.historyNextCursor ?? null}
                    history={state.history}
                    viewedVersion={viewedVersion}
                    publishedVersion={state.output.version || null}
                    dirty={dirty}
                    draftChanged={draftChanged}
                    disabled={!!busy}
                    onSelect={(version) =>
                      void openOverlay(state.overlay.id, version)
                    }
                  />
                ) : inspector === "layers" ? (
                  <LayerList
                    key={current!.id}
                    overlay={current!}
                    selected={selectedItems}
                    inactive={inactiveDesign}
                    disabled={editingDisabled}
                    onSelect={selectItem}
                    onProperties={(id) => {
                      setSelected(id);
                      setInspector("properties");
                    }}
                    onEdit={edit}
                    onEditGroup={editGroup}
                    onChange={commit}
                    onGroup={groupSelection}
                    onUngroup={ungroupSelection}
                    onMenu={openItemMenu}
                  />
                ) : selectedGroup || selection.length > 1 ? (
                  <GroupProperties
                    overlay={current!}
                    ids={selectedItems}
                    disabled={editingDisabled}
                    onChange={commit}
                    onEditGroup={editGroup}
                    onGroup={groupSelection}
                    onUngroup={ungroupSelection}
                    onDuplicate={duplicate}
                    onRemove={remove}
                    onReorder={(direction) =>
                      commit(
                        reorderOverlayItems(current!, selectedItems, direction),
                      )
                    }
                  />
                ) : selectedLayer ? (
                  <Suspense
                    fallback={
                      <Text as="p" tone="muted">
                        Loading properties…
                      </Text>
                    }
                  >
                    <LayerProperties
                      client={client ?? undefined}
                      key={`${state.hostId}:${current!.id}:${selectedLayer.id}${viewedVersion ? `:v${viewedVersion.version}` : ""}:${focusField}`}
                      fields={
                        readOnly
                          ? undefined
                          : draftSession.forLayer(selectedLayer.id)
                      }
                      reviewField={
                        !!focusField &&
                        (pending ?? invalidGoal)?.layerId === selectedLayer.id
                      }
                      layer={selectedLayer}
                      focus={{
                        active: !!focused,
                        unavailable: previewUnavailable,
                        open: () => {
                          if (!current || editingDisabled || previewUnavailable)
                            return;
                          if (
                            unfinishedCssDraft(
                              readCssDraft(
                                cssDraftKeys(
                                  state.hostId,
                                  current.id,
                                  selectedLayer.id,
                                ).scoped,
                              ),
                            )
                          ) {
                            setError(
                              "Finish the CSS edit before opening the preview.",
                            );
                            return;
                          }
                          draftSession.finish();
                          setPlaying(false);
                          setFocused({
                            hostId: state.hostId,
                            overlay: current,
                            layer: selectedLayer,
                          });
                        },
                      }}
                      onTestAlert={(playback) => {
                        if (editingDisabled || playback.draft !== current)
                          return;
                        setPreviewTarget({ type: "test", playback });
                        setPlaying(true);
                        setReplay((value) => value + 1);
                      }}
                      sourceSize={
                        selectedLayer.kind === "obs-source"
                          ? sourceSizes[selectedLayer.obsSource.inputUuid]
                          : undefined
                      }
                      onGestureStart={() => draftSession.begin()}
                      onGestureEnd={() => draftSession.end()}
                      accounts={state.accounts}
                      assets={state.assets}
                      overlay={current!}
                      runtime={connection.runtime}
                      disabled={editingDisabled}
                      dirty={dirty}
                      storageKey={cssDraftKeys(
                        state.hostId,
                        current!.id,
                        selectedLayer.id,
                        viewedVersion?.version,
                      )}
                      edit={(patch) => edit(selected, patch)}
                      duplicate={duplicate}
                      remove={remove}
                      reorder={(direction) => {
                        if (current && !editingDisabled)
                          commit(
                            reorderOverlayItems(current, [selected], direction),
                          );
                      }}
                      saveCss={async (patch) => {
                        if (editingDisabled || pending)
                          throw new Error(
                            pending
                              ? "Finish the pending input before saving CSS"
                              : "Wait for the host to be ready",
                          );
                        const edited = patchEditorLayer(
                          current!,
                          layerEdit(selectedLayer, patch),
                        );
                        if (edited.type === "rejected")
                          throw new Error(edited.reason);
                        const overlay = edited.overlay;
                        draftSession.finish();
                        const result = await submitDocument(
                          "Saving CSS",
                          () =>
                            client.request("/api/overlay/save", {
                              baseRevision: draftBase,
                              overlay,
                            }),
                          ({ id, revision }) => {
                            if (id === overlay.id)
                              draftSession.acknowledge(
                                overlay,
                                revision,
                                current!,
                              );
                          },
                        );
                        if (result?.id !== overlay.id)
                          throw new Error(
                            "Save not confirmed. Your CSS is preserved locally.",
                          );
                        replayLayer(selectedLayer.id);
                      }}
                    />
                  </Suspense>
                ) : (
                  <Text as="p" tone="muted">
                    Select a layer on the canvas.
                  </Text>
                )}
              </PanelTabs>
              <div
                data-inspector-css-footer
                {...stylex.props(shellStyles.cssFooter)}
              />
              <div {...stylex.props(shellStyles.publish)}>
                <PublicationStatus deployment={state.output.deployment} />
                {viewedVersion && (
                  <Text as="p" tone="muted" size="caption">
                    Republishing creates a new latest version.
                  </Text>
                )}
                {dirty && !viewedVersion && (
                  <div {...stylex.props(shellStyles.draftActions)}>
                    <Button
                      type="button"
                      disabled={
                        !!busy ||
                        !online ||
                        selectingOverlay ||
                        draftSession.otherWindow
                      }
                      onClick={() => {
                        draftSession.clear();
                      }}
                    >
                      <Undo2 size={14} /> Discard
                    </Button>
                    <Button
                      type="button"
                      disabled={
                        !!busy ||
                        !online ||
                        selectingOverlay ||
                        stale ||
                        draftSession.conflict
                      }
                      onClick={save}
                    >
                      Save draft
                    </Button>
                  </div>
                )}
                {pending && (
                  <Button
                    type="button"
                    variant="quiet"
                    size="small"
                    onClick={reviewInput}
                  >
                    Review unfinished{" "}
                    {pending.path === "source" ? "image URL" : "expression"}
                  </Button>
                )}
                {!pending && invalidGoal && (
                  <>
                    <Text as="p" size="caption" tone="danger" role="alert">
                      {invalidGoal.name}: {invalidGoal.message}
                    </Text>
                    {!readOnly && (
                      <Button type="button" size="small" onClick={reviewInput}>
                        Review goal
                      </Button>
                    )}
                  </>
                )}
                {unfinishedCss && (
                  <Text as="p" size="small" tone="muted">
                    Finish the CSS edit for {unfinishedCss.name} before
                    publishing or importing.
                  </Text>
                )}
                <PublishButton
                  deployment={state.output.deployment}
                  republish={!!viewedVersion}
                  disabled={
                    !!busy ||
                    stale ||
                    !!pending ||
                    !!invalidGoal ||
                    draftSession.otherWindow ||
                    draftSession.conflict ||
                    showSaved ||
                    loadingVersion ||
                    selectingOverlay ||
                    inactiveDesign ||
                    !!unfinishedCss ||
                    state.output.deployment.status === "pending" ||
                    !online ||
                    (!viewedVersion &&
                      !draftChanged &&
                      publishedCurrent &&
                      state.output.deployment.status !== "rejected" &&
                      state.output.deployment.status !== "released" &&
                      state.output.deployment.status !== "failed")
                  }
                  onPublish={publish}
                />
                {dirty && !unfinishedCss && (
                  <Text as="p" size="small" tone="muted">
                    Save or discard your draft before importing an overlay.
                  </Text>
                )}
                <div {...stylex.props(shellStyles.fileActions)}>
                  <Button
                    type="button"
                    disabled={
                      editingDisabled ||
                      dirty ||
                      !!unfinishedCss ||
                      draftSession.otherWindow
                    }
                    variant="quiet"
                    size="small"
                    onClick={() => importRef.current?.click()}
                  >
                    <Upload size={13} aria-hidden="true" /> Import overlay
                  </Button>
                  <Button
                    type="button"
                    disabled={!current}
                    variant="quiet"
                    size="small"
                    loading={!!exporting}
                    onClick={exportOverlay}
                  >
                    <Download size={13} aria-hidden="true" /> Export overlay
                  </Button>
                </div>
                <Input
                  ref={importRef}
                  type="file"
                  accept=".json"
                  hidden
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (
                      !file ||
                      editingDisabled ||
                      dirty ||
                      unfinishedCss ||
                      draftSession.otherWindow
                    )
                      return;
                    setBusy("Importing");
                    try {
                      if (file.size > 65 * 1024 * 1024)
                        throw new Error("Design bundle exceeds 65 MB");
                      const data = JSON.parse(await file.text());
                      if (!canReplaceDraft()) return;
                      if (data?.format === "stream3.design") {
                        const result = await action(
                          "Importing",
                          "/api/design/import",
                          {
                            id: state.overlay.id,
                            baseRevision: draftBase,
                            bundle: data,
                          },
                        );
                        if (result) clearEditor();
                      } else {
                        const overlay = {
                          ...validateOverlay(data),
                          id: state.overlay.id,
                        };
                        const receipt = await submitDocument(
                          "Importing",
                          () =>
                            client.request("/api/overlay/save", {
                              baseRevision: draftBase,
                              overlay,
                            }),
                          ({ id, revision }) => {
                            if (id === overlay.id)
                              draftSession.acknowledge(
                                overlay,
                                revision,
                                undefined,
                                true,
                              );
                          },
                        );
                        if (receipt?.id === overlay.id) clearEditor(false);
                      }
                    } catch (e) {
                      setError((e as Error).message);
                    } finally {
                      setBusy("");
                    }
                  }}
                />
              </div>
            </aside>
          </div>
        )}
        <DeferredWorkspace
          key={`live:${state.hostId}`}
          active={page === "live"}
        >
          <LiveDashboard
            active={page === "live"}
            destinationRequest={
              destinationTarget
                ? {
                    target: destinationTarget,
                    onHandled: () => setDestinationTarget(undefined),
                  }
                : undefined
            }
            onAutomations={() => go("automations")}
            snapshot={state}
            client={client}
            online={online && !stale}
            onConnections={(provider) =>
              openConnection({
                id:
                  provider ??
                  state.accounts?.find(
                    (item) =>
                      item.status === "auth-required" ||
                      item.status === "error",
                  )?.provider ??
                  "twitch",
                role: "channel",
              })
            }
            onConnectObs={() => openConnection({ id: "obs" })}
            onCreateAlert={
              !editingDisabled
                ? (event) => {
                    if (
                      !current ||
                      !canInsert ||
                      event.type === "system" ||
                      event.type === "threshold"
                    )
                      return;
                    const created = createEditorLayer(
                      "alert",
                      crypto.randomUUID(),
                    );
                    const layer = {
                      ...created,
                      name: `${event.name} ${event.type.replaceAll("_", " ")}`.slice(
                        0,
                        120,
                      ),
                      text: "{name} | {detail}",
                      alert: {
                        ...created.alert!,
                        event: event.type,
                        platform: event.platform,
                        sourceId: event.sourceId,
                        eventType:
                          event.type === "custom"
                            ? event.providerType
                            : undefined,
                        tier:
                          event.platform === "twitch" ? event.tier : undefined,
                        conditions:
                          event.type === "reward" && event.status
                            ? [
                                {
                                  field: "status",
                                  operator: "eq" as const,
                                  value: event.status,
                                },
                              ]
                            : undefined,
                      },
                    };
                    if (!insert(layer)) return;
                    replayLayer(layer.id);
                    setAlertPreview({
                      overlayId: current.id,
                      layerId: layer.id,
                      event,
                    });
                    go("studio");
                  }
                : undefined
            }
          />
        </DeferredWorkspace>
        {client && (
          <DeferredWorkspace
            key={`plugins:${state.hostId}`}
            active={page === "apps" || page === "devices"}
          >
            <Plugins
              link={pluginLink}
              onConnect={openConnection}
              onAutomations={(actionId) =>
                openAutomation({ view: "actions", actionId })
              }
              accounts={state.accounts ?? []}
              overlay={
                canInsert && current
                  ? { id: current.id, name: current.name }
                  : undefined
              }
              openOverlay={(id) => void openOverlay(id)}
              view={page === "devices" ? "devices" : "apps"}
              key={`plugins:${state.hostId}`}
              client={client}
              onInsert={
                canInsert
                  ? (manifest, componentId) => {
                      const added = createPluginLayer(
                        manifest,
                        componentId,
                        crypto.randomUUID(),
                      );
                      if (insert(added)) go("studio");
                    }
                  : undefined
              }
              active={page === "apps" || page === "devices"}
              online={online}
            />
          </DeferredWorkspace>
        )}
        {client && (
          <DeferredWorkspace
            key={`automations:${state.hostId}`}
            active={page === "automations"}
          >
            <Automations
              metrics={state.metrics}
              run={(label, path, body) =>
                path === "/api/variables/save"
                  ? client.request(path, body)
                  : action(label, path, body)
              }
              target={automationTarget}
              accounts={state.accounts}
              kickBot={state.kickBot}
              youtubeBot={state.youtubeBot}
              twitchBot={state.twitchBot}
              key={`automations:${state.hostId}`}
              hostId={state.hostId}
              client={client}
              active={page === "automations"}
              online={online}
            />
          </DeferredWorkspace>
        )}
        <DeferredWorkspace
          key={`connections:${state.hostId}`}
          active={page === "connections"}
        >
          <ConnectionsPage
            runtime={connection.runtime}
            key={`connections:${state.hostId}`}
            client={client}
            state={state}
            active={page === "connections"}
            busy={!!busy || !online}
            fresh={online}
            target={connectionTarget}
            action={(label, path, body) =>
              connection.runtime?.getSnapshot().status === "ready"
                ? action(label, path, body)
                : Promise.resolve(undefined)
            }
            initialPage={sidebar.initialConnection}
            onOutput={(id) => openOutput("native", id)}
            onUseInObs={(id) => openOutput("browser", id)}
            setError={setError}
            setNotice={setNotice}
          />
        </DeferredWorkspace>
        {page === "settings" && (
          <DeferredWorkspace active>
            <SettingsPage
              key={state.hostId}
              {...controls}
              theme={theme}
              onTheme={setTheme}
              onOpenValues={() =>
                openAutomation({ view: "sharing", section: "values" })
              }
              onSetup={() => {
                localStorage.setItem(setupStorageKey(state.hostId), "show");
                go("home");
              }}
            />
          </DeferredWorkspace>
        )}
      </main>
    </div>
  );
}
const documentStyles = stylex.create({
  inspectorPanel: {
    paddingTop: space.sm,
    paddingBottom: space.section,
    paddingInline: 14,
    "--inspector-bottom-inset": {
      default: "20px",
      "@media (max-width: 980px)": "0px",
    },
    overflow: { default: "auto", "@media (max-width: 980px)": "visible" },
  },
});
