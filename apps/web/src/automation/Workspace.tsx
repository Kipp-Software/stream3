import { useActionDraftSession } from "./editor/useActionDraftSession";
import { AutomationCatalogProvider } from "./AutomationCatalogContext";
import { StepPicker } from "./editor/StepPicker";
import { TriggerPicker } from "./editor/TriggerPicker";
import {
  interactionStatusPreset,
  interactionEndStatuses,
  setInteractionStatusPreset,
  type InteractionStatusPreset,
} from "./editor/interaction-status";
import {
  ActionArgumentInputs,
  readArgumentInputs,
} from "./editor/ActionArguments";
import {
  bindingPaths,
  isCallableManualTrigger,
  requiresActionArguments,
  automationObsTriggerFields,
  isTwitchGiftBombPreset,
  automationTriggerExample,
  newAutomation,
  AutomationRuntimeFieldsSchema,
  type AutomationDefinition,
  type AutomationBundle,
  type MetricsSnapshot,
  type ApiAction,
} from "@stream3/contracts";
import type { Reference } from "../editor/reference-editing";
import { PreviewDebugger } from "./runtime/PreviewDebugger";
import { ExportActions } from "./sharing/ExportActions";
import { ImportActions } from "./sharing/ImportActions";
import type {
  AccountConnection,
  AccountProvider,
  KickBotStatus,
  YoutubeBotStatus,
  TwitchBotStatus,
} from "@stream3/contracts";
import {
  createAutomationWorkspaceReader,
  type AutomationWorkspaceState,
} from "./workspace-state";
import { AutomationStepTree } from "./editor/StepTree";
import { ActionOptions } from "./editor/ActionOptions";
import {
  organizeActions,
  duplicateAction,
  extractActionBlock,
} from "./editor/organization";
import { StepActions } from "./editor/StepActions";
import { automationForm, automationControls } from "./form.styles";
import {
  memo,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import * as stylex from "@stylexjs/stylex";
import {
  ArrowDown,
  ArrowUp,
  Plus,
  Trash2,
  Workflow,
  ArrowLeft,
  Coffee,
  Sparkles,
  ChevronRight,
  TriangleAlert,
  Users,
  Upload,
  SlidersHorizontal,
  FlaskConical,
  Play,
  Square,
  ChevronDown,
  Download,
  Save,
  Undo2,
  Redo2,
  Star,
} from "lucide-react";
import type { Stream3Client } from "@stream3/client";
import * as Schema from "effect/Schema";
import { findProblemControl, focusProblemControl } from "./editor/flow-focus";
import { FlowOutline } from "./editor/FlowOutline";
import {
  flowProblems,
  parseEditorAction,
  normalizeFlowSelection,
  reconcileFlowSelection,
  sameFlowSelection,
  settingsSummary,
  type FlowSelection,
  type FlowProblem,
} from "./editor/flow-model";
import {
  actionDirectoryEntries,
  editDirectoryAction,
  discardActionDraft,
  editActionDraft,
  travelActionDraft,
  selectActionDraft,
} from "./editor/drafts";
import {
  StepEditor,
  ConditionEditor,
  condition,
  type ResourceCatalog,
} from "./editor/StepEditor";
import {
  automationStepGroups,
  isAutomationBlock,
  removeAutomationStep,
  reorderAutomationStep,
  automationFieldSuggestions,
} from "./editor/authoring";
import { AutomationTriggerEditor } from "./editor/TriggerEditor";
import { AutomationTriggerTest } from "./runtime/Diagnostics";
import { AutomationCommands } from "./resources/Commands";
import { AutomationRecipeDialog } from "./editor/RecipeDialog";
import { automationRecipes, type RecipeKind } from "./editor/recipes";
import { AudienceWorkspace } from "./resources/Audience";
import { AutomationMonitor } from "./runtime/Monitor";
import { AutomationAudioLibrary } from "./media/AudioLibrary";
import { AutomationControls } from "./editor/Controls";
import { Values } from "./resources/Data";
import { Quotes } from "./resources/Quotes";
import { MetricsPanel } from "../editor/MetricsPanel";
import { SharingWorkspace, type SharingView } from "./sharing/SharingWorkspace";
import { AutomationMidi } from "./media/Midi";
import { AutomationBadge } from "./appearance";
import { SegmentedControl } from "../ui/SegmentedControl";
import { Toggle } from "../ui/Toggle";
import { Toolbar } from "../ui/Toolbar";
import { Button, IconButton } from "../ui/Button";
import { SaveStatus } from "../ui/SaveStatus";
import {
  Menu,
  MenuTrigger,
  MenuPopup,
  MenuItem,
  MenuSeparator,
} from "../ui/Menu";
import { integrationStyles } from "../ui/integration.styles";
import { ActionGroup } from "../ui/ActionGroup";
import { ListItemButton } from "../ui/ListItemButton";
import { DocumentSection } from "../ui/DocumentPage";
import { automationViews } from "./destinations";
import { Fieldset } from "../ui/Fieldset";
import { Field, Input, Textarea } from "../ui/Field";
import { NumberField } from "../ui/NumberField";
import { Select } from "../ui/Select";
import { Section } from "../ui/Section";
import { Text } from "../ui/Text";
import { CheckboxField } from "../ui/Checkbox";
import { colors, space } from "../ui/tokens.stylex";
function download(bundle: AutomationBundle) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "stream3-automations.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function sampleScalarText(value: unknown): string {
  return typeof value === "string"
    ? value
    : typeof value === "number" || typeof value === "boolean"
      ? String(value)
      : "";
}

type AutomationView = (typeof automationViews)[number]["value"];
export type AutomationTarget =
  | { view: Exclude<AutomationView, "sharing" | "actions"> }
  | { view: "actions"; actionId?: string }
  | { view: "sharing"; section: SharingView };

const viewOptions = automationViews.map(({ value, label, icon: Icon }) => ({
  value,
  label: (
    <>
      <Icon size={14} />
      {label}
    </>
  ),
}));
const recipeIcons = { sparkles: Sparkles, users: Users, coffee: Coffee };

export const Automations = memo(function Automations({
  client,
  active,
  online,
  hostId,
  accounts = [],
  kickBot,
  youtubeBot,
  twitchBot,
  metrics,
  run,
  target,
}: {
  client: Stream3Client;
  active: boolean;
  online: boolean;
  hostId: string;
  accounts?: readonly AccountConnection[];
  kickBot?: KickBotStatus;
  youtubeBot?: YoutubeBotStatus;
  twitchBot?: TwitchBotStatus;
  metrics?: MetricsSnapshot;
  run?: ApiAction;
  target?: AutomationTarget;
}) {
  const [exporting, setExporting] = useState(false);
  const [workspace, setWorkspace] = useState<AutomationWorkspaceState | null>(
    null,
  );
  const state = workspace?.execution;
  const {
    drafts,
    update: setDrafts,
    save: saveDraft,
    saving,
    recovered,
    error: recoveryError,
  } = useActionDraftSession(client, hostId);
  const session = drafts.selectedId
    ? drafts.sessions[drafts.selectedId]
    : undefined;
  const draft = session?.definition ?? null;
  const revision = session?.revision ?? 0;
  const dirty = session?.dirty ?? false;
  const sample = session?.sample ?? '{"name":"Alex","amount":10}';
  const exampleTrigger = draft?.triggers.find(
    (item) => item.type === "event" || item.type === "obs",
  );
  const actionInputs = useMemo(
    () => readArgumentInputs(draft?.argumentSchema, session?.argumentInputs),
    [draft?.argumentSchema, session?.argumentInputs],
  );
  const updateInputs = (
    input:
      | { sample: string }
      | { argumentInputs: Readonly<Record<string, string>> },
  ) =>
    setDrafts((current) => {
      const id = current.selectedId;
      return id
        ? {
            ...current,
            sessions: {
              ...current.sessions,
              [id]: { ...current.sessions[id], ...input },
            },
          }
        : current;
    });
  const setSample = (sample: string) => updateInputs({ sample });
  const sampleValues = useMemo(() => {
    try {
      return Schema.decodeUnknownSync(AutomationRuntimeFieldsSchema)(
        JSON.parse(sample),
      );
    } catch {
      return null;
    }
  }, [sample]);
  const [operationError, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [packageText, setPackageText] = useState("");
  const error = operationError || recoveryError;
  const [sharingView, setSharingView] = useState<SharingView>("sounds");
  const [view, setView] = useState<AutomationView>("actions");
  const [appliedTarget, setAppliedTarget] = useState<AutomationTarget>();
  if (active && target !== appliedTarget) {
    setAppliedTarget(target);
    if (target) {
      setView(target.view);
      if (target.view === "sharing") setSharingView(target.section);
      setNotice("");
    }
  }
  const [recipe, setRecipe] = useState<{
    kind: RecipeKind;
    rewardId?: string;
    provider?: AccountProvider;
  } | null>(null);
  const [catalog, setCatalog] = useState<ResourceCatalog | null>(null);
  useEffect(() => {
    if (!active || !online) return;
    const controller = new AbortController();
    void client
      .request("/api/automations/catalog", {}, { signal: controller.signal })
      .then((value) => {
        if (!controller.signal.aborted) setCatalog(value);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted)
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not load action resources",
          );
      });
    return () => controller.abort();
  }, [client, active, online]);
  const [query, setQuery] = useState("");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [selection, setSelection] = useState<FlowSelection>({
    type: "overview",
  });
  const [detailOpen, setDetailOpen] = useState(false);
  const inspector = useRef<HTMLDivElement>(null);
  const problemId = useId();
  const flowScroll = useRef<HTMLDivElement>(null);
  const selectedFlow = draft
    ? normalizeFlowSelection(selection, draft)
    : selection;
  const selectedStep = selectedFlow.type === "step" ? selectedFlow.index : -1;
  const openSelection = (next: FlowSelection) => {
    setSelection(next);
    setDetailOpen(true);
    requestAnimationFrame(() => {
      const back = inspector.current?.querySelector<HTMLElement>(
        "[data-back-to-flow]",
      );
      if (back?.getClientRects().length)
        inspector.current
          ?.querySelector<HTMLElement>("[data-inspector-heading]")
          ?.focus();
    });
  };
  const setSelectedStep = (index: number) =>
    openSelection({ type: "step", index });
  const backToFlow = () => {
    setDetailOpen(false);
    requestAnimationFrame(() => {
      const selector = `[data-flow-target="${selectedFlow.type}-${"index" in selectedFlow ? selectedFlow.index : ""}"]`;
      editor.current?.querySelector<HTMLElement>(selector)?.focus();
    });
  };
  const stepGroups = useMemo(
    () => automationStepGroups(draft?.steps ?? []),
    [draft?.steps],
  );
  const [inspectedRun, setInspectedRun] = useState<string | null>(null);

  const editor = useRef<HTMLElement>(null);
  const problems = useMemo(() => (draft ? flowProblems(draft) : []), [draft]);
  const nameError = problems.find(
    (problem) => problem.target.type === "name",
  )?.message;
  const validation = problems[0] ?? null;
  const selectedProblems = problems.filter((problem) =>
    sameFlowSelection(problem.target, selectedFlow),
  );
  useLayoutEffect(() => {
    const scope = inspector.current;
    if (!scope) return;
    const restorations: (() => void)[] = [];
    selectedProblems.forEach((problem, index) => {
      const control = findProblemControl(scope, problem);
      if (!control) return;
      const invalid = control.getAttribute("aria-invalid");
      const describedBy = control.getAttribute("aria-describedby");
      // Leave an editor's own invalid state under its React prop's ownership.
      // Restoring that value after a later commit would revive a cleared error.
      if (invalid !== "true") control.setAttribute("aria-invalid", "true");
      control.setAttribute(
        "aria-describedby",
        [describedBy, `${problemId}-${index}`].filter(Boolean).join(" "),
      );
      restorations.push(() => {
        if (invalid === null) control.removeAttribute("aria-invalid");
        else if (invalid !== "true")
          control.setAttribute("aria-invalid", invalid);
        if (describedBy === null) control.removeAttribute("aria-describedby");
        else control.setAttribute("aria-describedby", describedBy);
      });
    });
    return () => restorations.reverse().forEach((restore) => restore());
  }, [selectedProblems, problemId]);
  const travelHistory = (direction: "undo" | "redo") => {
    const next = travelActionDraft(drafts, direction);
    const nextDefinition = next.selectedId
      ? next.sessions[next.selectedId]?.definition
      : undefined;
    if (draft && nextDefinition)
      setSelection(reconcileFlowSelection(selectedFlow, draft, nextDefinition));
    setDrafts(next);
  };
  const revealProblem = (problem: FlowProblem) => {
    openSelection(problem.target);
    requestAnimationFrame(() => {
      const scope =
        problem.target.type === "name" ? editor.current : inspector.current;
      if (problem.target.type === "name")
        editor.current
          ?.querySelector<HTMLElement>('[aria-label="Action name"]')
          ?.focus();
      else if (scope) focusProblemControl(scope, problem);
    });
  };
  const selectAction = (
    item: AutomationWorkspaceState["saved"][number],
    triggerIndex?: number,
  ) => {
    setDrafts((current) => selectActionDraft(current, item));
    if (triggerIndex !== undefined)
      openSelection({ type: "trigger", index: triggerIndex });
    else {
      setSelection({ type: "overview" });
      setDetailOpen(false);
    }
    setView("actions");
    setQuery("");
    setFavoritesOnly(false);
    setError("");
    setNotice("");
  };
  const workspaceReader = useRef<ReturnType<
    typeof createAutomationWorkspaceReader
  > | null>(null);
  const openedTarget = useRef<AutomationTarget | undefined>(undefined);
  const receiveWorkspace = useEffectEvent((next: AutomationWorkspaceState) => {
    setWorkspace(next);
    if (
      !active ||
      !recovered ||
      target?.view !== "actions" ||
      !target.actionId ||
      target === openedTarget.current
    )
      return;
    openedTarget.current = target;
    const saved = next.saved.find(
      (item) => item.definition.id === target.actionId,
    );
    if (saved) selectAction(saved);
    else setError("This action is no longer available.");
  });
  useEffect(() => {
    if (!active || !online) return;
    const reader = createAutomationWorkspaceReader(client, receiveWorkspace);
    workspaceReader.current = reader;
    return () => {
      reader.close();
      workspaceReader.current = null;
    };
  }, [client, active, online]);
  const refresh = () => workspaceReader.current?.refresh() ?? Promise.resolve();
  useEffect(() => {
    if (!active || !online) return;
    let stopped = false;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        await workspaceReader.current?.refresh(controller.signal);
      } catch (e) {
        if (!stopped)
          setError(
            e instanceof Error ? e.message : "Could not load automations",
          );
      } finally {
        if (!stopped)
          timer = setTimeout(
            () => void poll(),
            view === "runs" || workspace?.deployment.status === "pending"
              ? 1500
              : 10000,
          );
      }
    };
    void poll();
    return () => {
      stopped = true;
      controller.abort();
      clearTimeout(timer);
    };
  }, [
    client,
    active,
    online,
    view,
    workspace?.deployment.status,
    target,
    recovered,
  ]);
  const action = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
      await refresh();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Operation failed. Your edits are still here.",
      );
    } finally {
      setBusy(false);
    }
  };
  const edit = (next: AutomationDefinition, mergeKey?: string) => {
    // An inserted or pasted step gets a new identity. Reordering preserves it.
    const retained = new Set(draft?.steps);
    const ids = new Set(
      next.steps.filter((s) => retained.has(s)).map((s) => s.stepId),
    );
    const steps = next.steps.map((step) => {
      if (retained.has(step) && step.stepId) return step;
      const stepId =
        step.stepId && !ids.has(step.stepId)
          ? step.stepId
          : crypto.randomUUID();
      ids.add(stepId);
      return step.stepId === stepId ? step : { ...step, stepId };
    });
    setDrafts((current) =>
      editActionDraft(
        current,
        { ...next, steps },
        mergeKey ? { key: mergeKey, at: Date.now() } : undefined,
      ),
    );
    setNotice("");
  };
  const conditionReferences: Reference[] = [
    ...(draft?.triggers.flatMap((trigger): Reference[] => {
      const names =
        trigger.type === "chat"
          ? [
              "name",
              "userId",
              "triggerId",
              "chat",
              "message",
              "message_id",
              "channel_id",
              ...(trigger.provider !== "youtube" ? ["username"] : []),
              ...(trigger.provider === "twitch"
                ? ["mentions", "mentions_status"]
                : []),
              "command",
              "args",
              "role",
              "firstMessage",
              "firstWordsUntilReset",
              "live",
              ...(trigger.arguments ?? []).map((arg) => `command.${arg.name}`),
            ]
          : trigger.type === "manual"
            ? Object.keys(sampleValues ?? {})
            : trigger.type === "cron"
              ? ["triggerId", "expression", "timezone", "triggeredAt"]
              : trigger.type === "timer"
                ? ["triggerId"]
                : trigger.type === "value"
                  ? [
                      "scope",
                      "key",
                      "previous",
                      "current",
                      "userLogin",
                      "previousExists",
                      "currentExists",
                    ]
                  : trigger.type === "obs"
                    ? automationObsTriggerFields(trigger.event).map(
                        (field) => field.name,
                      )
                    : [];
      return trigger.type === "event"
        ? (catalog?.events
            .find(
              (event) =>
                event.event === trigger.event &&
                event.source === trigger.source &&
                event.twitchReward?.event === trigger.twitchReward?.event &&
                event.twitchPowerUp?.event === trigger.twitchPowerUp?.event &&
                isTwitchGiftBombPreset(event.twitchNotification) ===
                  isTwitchGiftBombPreset(trigger.twitchNotification) &&
                event.twitchHypeTrain?.event ===
                  trigger.twitchHypeTrain?.event &&
                Boolean(event.twitchStreamUpdate) ===
                  Boolean(trigger.twitchStreamUpdate),
            )
            ?.fields.map((field) => ({
              name: field.name,
              kind: "variable" as const,
              detail: `${field.label} / ${field.type} / ${trigger.event} event`,
            })) ?? [])
        : names.map((name) => ({
            name,
            kind: "variable",
            detail: `${trigger.type} trigger field`,
          }));
    }) ?? []),
    ...(state?.values ?? []).map((row) => ({
      name: `global.${row.key}`,
      kind: "variable" as const,
      detail: `Saved global / ${typeof row.value} / ${JSON.stringify(row.value)}`,
    })),
    ...Object.values(metrics?.metrics ?? {}).map((metric) => ({
      name: `metric.${metric.key}`,
      kind: "metric" as const,
      detail: `${metric.label} / ${metric.type} / ${metric.value ?? "unavailable"} ${metric.unit}`,
    })),
    ...(metrics?.definitions ?? []).map((variable) => ({
      name: `variable.${variable.name}`,
      kind: "variable" as const,
      detail: `Workspace variable / ${variable.expression}`,
    })),
  ].filter(
    (ref, index, refs) =>
      refs.findIndex((other) => other.name === ref.name) === index,
  );
  const savedActions = (workspace?.saved ?? []).map((saved) => ({
    ...saved,
    enabled:
      state?.definitions.find(
        (item) => item.definition.id === saved.definition.id,
      )?.enabled ?? false,
  }));
  const selectedLive = state?.definitions.find(
    (item) => item.definition.id === draft?.id,
  );
  const selected = savedActions.find((d) => d.definition.id === draft?.id);
  const disabled = busy || !online;
  const atCapacity =
    new Set([
      ...(savedActions.map((item) => item.definition.id) ?? []),
      ...Object.keys(drafts.sessions),
    ]).size >= 100;
  const actionEntries = actionDirectoryEntries(
    workspace?.saved ?? [],
    state?.definitions ?? [],
    drafts,
  );
  const actionGroups = organizeActions(actionEntries, query, favoritesOnly);
  const createAction = (definition: AutomationDefinition) => {
    if (atCapacity || !recovered) return;
    edit({
      ...definition,
      triggers: definition.triggers.map((t) => ({
        ...t,
        triggerId: t.triggerId ?? crypto.randomUUID(),
      })),
    });
    setSelection({ type: "overview" });
    setDetailOpen(false);
    setView("actions");
    setQuery("");
    setFavoritesOnly(false);
  };
  const startAction = () => createAction(newAutomation(crypto.randomUUID()));
  const openAction = (id: string, triggerIndex?: number) => {
    const item = actionEntries.find((entry) => entry.definition.id === id);
    if (!item) return;
    selectAction(
      workspace?.saved.find((saved) => saved.definition.id === id) ?? item,
      triggerIndex,
    );
  };
  return (
    <AutomationCatalogProvider
      client={client}
      active={active && online}
      accounts={accounts}
      metrics={metrics}
    >
      <div
        hidden={!active}
        {...stylex.props(
          styles.root,
          automationControls,
          !active && styles.hidden,
        )}
      >
        <Fieldset xstyle={styles.page}>
          <div {...stylex.props(styles.workspaceHeader)}>
            <h1 {...stylex.props(integrationStyles.title)}>Automations</h1>
            <SegmentedControl
              label="Automation workspace"
              value={view}
              onValueChange={(next) => {
                setView(next);
                setNotice("");
              }}
              options={viewOptions}
            />
          </div>
          {(workspace?.deployment.status === "pending" ||
            workspace?.deployment.status === "failed") && (
            <div {...stylex.props(styles.row)}>
              {workspace?.deployment.status === "pending" && (
                <Text as="output" size="small" tone="muted">
                  Applying saved actions…
                </Text>
              )}
              {workspace?.deployment.status === "failed" && (
                <>
                  <Text size="small" role="alert" tone="danger">
                    {workspace.deployment.error}
                  </Text>
                  <Button
                    size="small"
                    disabled={disabled}
                    onClick={() =>
                      void action(async () => {
                        if (workspace.deployment.status !== "failed") return;
                        await client.request("/api/automation-drafts/retry", {
                          operationId: workspace.deployment.request.operationId,
                        });
                      })
                    }
                  >
                    Retry applying
                  </Button>
                </>
              )}
            </div>
          )}
          {(view === "actions" || view === "runs") && !state && !error && (
            <Text as="output" tone="muted">
              {online ? "Loading automations…" : "Waiting for connection…"}
            </Text>
          )}
          <div
            hidden={view !== "actions"}
            {...stylex.props(
              styles.actionView,
              view !== "actions" && styles.hidden,
            )}
          >
            {/* Keyboard shortcuts delegate from editor controls in this named region. */}
            {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
            <section
              aria-label="Automation editor"
              ref={editor}
              {...stylex.props(styles.workspace)}
              onKeyDown={(event) => {
                if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
                if (
                  event.target instanceof HTMLElement &&
                  event.target.closest(
                    'input,textarea,[contenteditable="true"],[role="textbox"]',
                  )
                )
                  return;
                const key = event.key.toLowerCase();
                if (key === "z" || key === "y") {
                  event.preventDefault();
                  travelHistory(
                    key === "y" || event.shiftKey ? "redo" : "undo",
                  );
                }
              }}
            >
              <aside aria-label="Actions" {...stylex.props(styles.library)}>
                <div {...stylex.props(styles.panelHeader)}>
                  <Menu>
                    <MenuTrigger
                      render={
                        <Button
                          size="small"
                          disabled={!recovered || atCapacity}
                        />
                      }
                    >
                      <Plus size={14} /> New action <ChevronDown size={12} />
                    </MenuTrigger>
                    <MenuPopup label="New action" align="start">
                      <MenuItem onClick={startAction}>From scratch</MenuItem>
                      <MenuSeparator />
                      {automationRecipes.map((recipe) => (
                        <MenuItem
                          key={recipe.id}
                          disabled={disabled}
                          onClick={() => setRecipe({ kind: recipe.id })}
                        >
                          {recipe.name}
                        </MenuItem>
                      ))}
                    </MenuPopup>
                  </Menu>
                  <Toggle
                    size="icon"
                    title="Favorites"
                    aria-label="Show favorite actions"
                    pressed={favoritesOnly}
                    onPressedChange={setFavoritesOnly}
                  >
                    <Star size={14} />
                  </Toggle>
                  <IconButton
                    label="Export actions"
                    disabled={disabled || !savedActions.length}
                    onClick={() => setExporting(true)}
                  >
                    <Download size={14} />
                  </IconButton>
                </div>
                <div {...stylex.props(styles.libraryBody)}>
                  <Input
                    data-workspace-search
                    aria-label="Search actions"
                    placeholder="Search actions…"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                  {actionGroups.length === 0 && recovered && state && (
                    <>
                      <Text size="small" tone="muted">
                        {query
                          ? "No matching actions."
                          : favoritesOnly
                            ? "No favorite actions yet."
                            : "No actions yet."}
                      </Text>
                      {(query || favoritesOnly) && (
                        <Button
                          size="small"
                          variant="quiet"
                          onClick={() => {
                            setQuery("");
                            setFavoritesOnly(false);
                          }}
                        >
                          Clear filters
                        </Button>
                      )}
                    </>
                  )}
                  {actionGroups.map((group) => (
                    <Section
                      key={group.name}
                      title={group.name}
                      hint={String(group.items.length)}
                    >
                      {group.items.map((item) => (
                        <div
                          key={item.definition.id}
                          {...stylex.props(
                            styles.catalogItem,
                            draft?.id === item.definition.id &&
                              styles.selectedItem,
                          )}
                        >
                          <Button
                            variant="quiet"
                            size="small"
                            aria-pressed={draft?.id === item.definition.id}
                            title={item.displayName}
                            xstyle={styles.libraryButton}
                            onClick={() => {
                              setDrafts((current) =>
                                selectActionDraft(
                                  current,
                                  workspace?.saved.find(
                                    (saved) =>
                                      saved.definition.id ===
                                      item.definition.id,
                                  ) ?? item,
                                ),
                              );
                              setSelection({ type: "overview" });
                              setDetailOpen(false);
                              setNotice("");
                              setError("");
                            }}
                          >
                            <span {...stylex.props(styles.libraryTitle)}>
                              {item.definition.favorite ? (
                                <Star size={14} />
                              ) : (
                                <Workflow size={14} />
                              )}
                              <span {...stylex.props(styles.libraryName)}>
                                {item.displayName}
                              </span>
                            </span>
                            <span {...stylex.props(styles.libraryMeta)}>
                              <AutomationBadge
                                kind={{
                                  entity: "definition",
                                  type: drafts.sessions[item.definition.id]
                                    ?.dirty
                                    ? "draft"
                                    : state?.definitions.find(
                                          (live) =>
                                            live.definition.id ===
                                            item.definition.id,
                                        )?.enabled
                                      ? "enabled"
                                      : "disabled",
                                }}
                              />
                              <Text size="small" tone="muted">
                                {item.definition.queue}
                              </Text>
                            </span>
                          </Button>
                          <IconButton
                            variant="quiet"
                            label={`${item.enabled ? "Disable" : "Enable"} ${item.displayName}`}
                            title={item.enabled ? "Disable" : "Enable"}
                            xstyle={[
                              styles.catalogToggle,
                              item.enabled && styles.enabled,
                            ]}
                            disabled={
                              disabled ||
                              item.revision === 0 ||
                              workspace?.deployment.status === "pending"
                            }
                            onClick={() =>
                              void action(async () => {
                                await saveDraft(
                                  {
                                    definition: savedActions.find(
                                      (saved) =>
                                        saved.definition.id ===
                                        item.definition.id,
                                    )!.definition,
                                    expectedRevision: item.revision,
                                    enabled: !item.enabled,
                                  },
                                  -1,
                                );
                              })
                            }
                          >
                            {item.enabled ? (
                              <Square size={12} />
                            ) : (
                              <Play size={12} />
                            )}
                          </IconButton>
                        </div>
                      ))}
                    </Section>
                  ))}
                </div>
              </aside>
              {!draft && state && (
                <div {...stylex.props(styles.start)}>
                  <h2 {...stylex.props(styles.title)}>
                    {actionEntries.length
                      ? "Select an action"
                      : "Create your first action"}
                  </h2>
                  <Text tone="muted" size="small">
                    {atCapacity
                      ? "Action limit reached (100)."
                      : "Choose a trigger and add steps. New actions start disabled."}
                  </Text>
                  <ActionGroup>
                    <Button
                      size="small"
                      variant="primary"
                      disabled={!recovered || atCapacity}
                      onClick={startAction}
                    >
                      <Plus size={14} /> Create action
                    </Button>
                    <Button
                      size="small"
                      onClick={() => {
                        setView("sharing");
                        setSharingView("import");
                        setNotice("");
                      }}
                    >
                      <Upload size={14} /> Import actions
                    </Button>
                  </ActionGroup>
                  {!atCapacity && (
                    <DocumentSection compact title="Recipes">
                      {automationRecipes.map((recipe) => {
                        const Icon = recipeIcons[recipe.icon];
                        return (
                          <ListItemButton
                            key={recipe.id}
                            title={recipe.name}
                            description={recipe.detail}
                            leading={<Icon size={16} />}
                            trailing={<ChevronRight size={14} />}
                            disabled={!recovered || disabled}
                            onClick={() => setRecipe({ kind: recipe.id })}
                          />
                        );
                      })}
                    </DocumentSection>
                  )}
                </div>
              )}
              {draft && (
                <section
                  aria-label="Action editor"
                  {...stylex.props(styles.editor)}
                >
                  <div
                    {...stylex.props(styles.panelHeader, styles.actionHeader)}
                  >
                    <Field
                      layout="row"
                      xstyle={[
                        styles.nameField,
                        !!nameError && styles.nameWithError,
                      ]}
                      label="Name"
                      error={nameError}
                    >
                      <Input
                        aria-label="Action name"
                        value={draft.name}
                        onChange={(e) =>
                          edit({ ...draft, name: e.target.value }, "name")
                        }
                      />
                    </Field>
                    <IconButton
                      label="Undo action edit"
                      shortcut="⌘/Ctrl Z"
                      disabled={!session?.history?.past.length}
                      onClick={() => travelHistory("undo")}
                    >
                      <Undo2 size={14} />
                    </IconButton>
                    <IconButton
                      label="Redo action edit"
                      shortcut="⌘/Ctrl Shift Z"
                      disabled={!session?.history?.future.length}
                      onClick={() => travelHistory("redo")}
                    >
                      <Redo2 size={14} />
                    </IconButton>
                    <ActionOptions
                      key={draft.id}
                      definition={draft}
                      change={edit}
                      atCapacity={atCapacity}
                      duplicate={() => {
                        edit(duplicateAction(draft, crypto.randomUUID()));
                        setSelectedStep(0);
                        setQuery("");
                        setFavoritesOnly(false);
                      }}
                    />
                    <AutomationBadge
                      kind={{
                        entity: "definition",
                        type: dirty
                          ? "draft"
                          : selected?.enabled
                            ? "enabled"
                            : "disabled",
                      }}
                    />
                  </div>
                  <div {...stylex.props(styles.flowToolbar)}>
                    <Text size="small" tone="muted">
                      When → If → Then
                    </Text>
                    <div {...stylex.props(styles.row)}>
                      <Button
                        size="small"
                        variant="quiet"
                        data-flow-target="test-"
                        aria-pressed={selectedFlow.type === "test"}
                        onClick={() => openSelection({ type: "test" })}
                      >
                        <FlaskConical size={14} />
                        Test
                      </Button>
                      <Button
                        size="small"
                        variant="quiet"
                        data-flow-target="settings-"
                        aria-pressed={selectedFlow.type === "settings"}
                        onClick={() => openSelection({ type: "settings" })}
                      >
                        <SlidersHorizontal size={14} />
                        Settings
                        {problems.some((p) => p.target.type === "settings") && (
                          <TriangleAlert size={13} />
                        )}
                      </Button>
                    </div>
                  </div>
                  {settingsSummary(draft) && (
                    <Button
                      size="small"
                      variant="quiet"
                      xstyle={styles.settingsSummary}
                      onClick={() => openSelection({ type: "settings" })}
                    >
                      {settingsSummary(draft)}
                    </Button>
                  )}
                  <div {...stylex.props(styles.flowWorkspace)}>
                    <Toolbar
                      label="Automation flow"
                      orientation="vertical"
                      ref={flowScroll}
                      xstyle={
                        detailOpen
                          ? [styles.flow, styles.hideNarrow]
                          : styles.flow
                      }
                    >
                      <FlowOutline
                        definition={draft}
                        catalog={catalog}
                        selection={selectedFlow}
                        select={openSelection}
                        problems={problems}
                        addTrigger={(trigger) => {
                          edit({
                            ...draft,
                            triggers: [...draft.triggers, trigger],
                          });
                          openSelection({
                            type: "trigger",
                            index: draft.triggers.length,
                          });
                        }}
                        changeConditionMatch={(conditionMatch) =>
                          edit({ ...draft, conditionMatch })
                        }
                        addStep={(next, index) => {
                          edit({ ...draft, steps: next });
                          setSelectedStep(index);
                        }}
                        addCondition={() => {
                          edit({
                            ...draft,
                            conditions: [...draft.conditions, condition()],
                          });
                          openSelection({
                            type: "condition",
                            index: draft.conditions.length,
                          });
                        }}
                      >
                        <AutomationStepTree
                          key={draft.id}
                          scrollContainer={flowScroll}
                          alerts={catalog?.alerts}
                          steps={draft.steps}
                          selected={selectedStep}
                          problems={problems
                            .filter((p) => p.target.type === "step")
                            .map((p) => ({
                              index:
                                p.target.type === "step" ? p.target.index : -1,
                              message: p.message,
                            }))}
                          select={setSelectedStep}
                          names={
                            new Map(
                              savedActions.map((d) => [
                                d.definition.id,
                                d.definition.name,
                              ]) ?? [],
                            )
                          }
                          change={(steps, index) => {
                            edit({ ...draft, steps });
                            setSelectedStep(index);
                          }}
                        />
                      </FlowOutline>
                    </Toolbar>
                    <div
                      ref={inspector}
                      aria-label="Action inspector"
                      {...stylex.props(
                        styles.inspector,
                        detailOpen && styles.inspectorOpen,
                      )}
                    >
                      <div
                        data-inspector-heading
                        tabIndex={-1}
                        {...stylex.props(styles.inspectorHeader)}
                      >
                        <Button
                          size="small"
                          variant="quiet"
                          data-back-to-flow
                          xstyle={styles.back}
                          onClick={backToFlow}
                        >
                          <ArrowLeft size={13} />
                          Back to flow
                        </Button>
                        <Text size="small">
                          {"index" in selectedFlow
                            ? `${selectedFlow.type === "step" ? "Step" : selectedFlow.type === "trigger" ? "Trigger" : "Condition"} ${selectedFlow.index + 1}`
                            : {
                                overview: "Properties",
                                settings: "Queue & cooldowns",
                                test: "Test automation",
                                name: "Action name",
                                problems: "Problems to fix",
                              }[selectedFlow.type]}
                        </Text>
                      </div>
                      <div {...stylex.props(styles.inspectorBody)}>
                        {selectedProblems.length > 0 && (
                          <div
                            role="alert"
                            {...stylex.props(styles.problemPanel)}
                          >
                            {selectedProblems.map((problem, index) => (
                              <Button
                                key={index}
                                id={`${problemId}-${index}`}
                                size="small"
                                variant="danger"
                                xstyle={styles.problemButton}
                                onClick={() => revealProblem(problem)}
                              >
                                <TriangleAlert size={13} />
                                {problem.message}
                              </Button>
                            ))}
                          </div>
                        )}
                        {selectedFlow.type === "problems" && (
                          <div {...stylex.props(styles.stack)}>
                            {problems.length ? (
                              problems.map((problem, index) => (
                                <Button
                                  key={index}
                                  size="small"
                                  variant="danger"
                                  xstyle={styles.problemButton}
                                  onClick={() => revealProblem(problem)}
                                >
                                  <TriangleAlert size={13} />
                                  {problem.message}
                                </Button>
                              ))
                            ) : (
                              <Text size="small">All problems resolved.</Text>
                            )}
                          </div>
                        )}
                        {(selectedFlow.type === "overview" ||
                          selectedFlow.type === "name") && (
                          <Text size="small" tone="muted">
                            Select a trigger, condition or step to edit it.
                          </Text>
                        )}
                        {draft.triggers.map((t, index) =>
                          selectedFlow.type === "trigger" &&
                          selectedFlow.index === index ? (
                            <div
                              key={index}
                              data-trigger-index={index}
                              {...stylex.props(styles.card)}
                            >
                              <div {...stylex.props(styles.row)}>
                                <TriggerPicker
                                  label="Trigger"
                                  catalog={catalog}
                                  trigger={t}
                                  onSelect={(trigger) =>
                                    edit({
                                      ...draft,
                                      triggers: draft.triggers.map((old, i) =>
                                        i === index ? trigger : old,
                                      ),
                                    })
                                  }
                                />
                                <IconButton
                                  label="Remove trigger"
                                  disabled={draft.triggers.length === 1}
                                  onClick={() => {
                                    edit({
                                      ...draft,
                                      triggers: draft.triggers.filter(
                                        (_, i) => i !== index,
                                      ),
                                    });
                                    openSelection({
                                      type: "trigger",
                                      index: Math.max(0, index - 1),
                                    });
                                  }}
                                >
                                  <Trash2 size={14} />
                                </IconButton>
                              </div>
                              <AutomationTriggerEditor
                                active={active && online && view === "actions"}
                                client={client}
                                accounts={accounts}
                                trigger={t}
                                catalog={catalog}
                                change={(trigger) =>
                                  edit({
                                    ...draft,
                                    triggers: draft.triggers.map((old, i) =>
                                      i === index ? trigger : old,
                                    ),
                                  })
                                }
                              />
                              {t.type === "event" &&
                                t.source === "twitch" &&
                                (t.event === "poll_end" ||
                                  t.event === "prediction_end") && (
                                  <>
                                    <Field
                                      label={
                                        t.event === "poll_end"
                                          ? "Poll end status"
                                          : "Prediction end status"
                                      }
                                    >
                                      <Select
                                        value={interactionStatusPreset(
                                          t.event,
                                          draft.conditions,
                                        )}
                                        options={[
                                          {
                                            value: "all",
                                            label: "All endings",
                                          },
                                          ...interactionEndStatuses[
                                            t.event
                                          ].map((value) => ({
                                            value,
                                            label:
                                              value[0].toUpperCase() +
                                              value.slice(1),
                                          })),
                                          ...(interactionStatusPreset(
                                            t.event,
                                            draft.conditions,
                                          ) === "custom"
                                            ? [
                                                {
                                                  value: "custom",
                                                  label: "Custom conditions",
                                                },
                                              ]
                                            : []),
                                        ]}
                                        disabled={
                                          setInteractionStatusPreset(
                                            t.event === "prediction_end"
                                              ? "prediction_end"
                                              : "poll_end",
                                            draft.conditions,
                                            "all",
                                          ).length >= 16
                                        }
                                        onValueChange={(value) => {
                                          if (value !== "custom")
                                            edit({
                                              ...draft,
                                              conditions:
                                                setInteractionStatusPreset(
                                                  t.event === "prediction_end"
                                                    ? "prediction_end"
                                                    : "poll_end",
                                                  draft.conditions,
                                                  value as InteractionStatusPreset,
                                                ),
                                            });
                                        }}
                                      />
                                    </Field>
                                  </>
                                )}
                            </div>
                          ) : null,
                        )}
                        {draft.conditions.map((c, index) =>
                          selectedFlow.type === "condition" &&
                          selectedFlow.index === index ? (
                            <div
                              key={index}
                              data-condition-index={index}
                              {...stylex.props(styles.card)}
                            >
                              <ConditionEditor
                                references={conditionReferences}
                                value={c}
                                change={(next) =>
                                  edit({
                                    ...draft,
                                    conditions: draft.conditions.map((old, i) =>
                                      i === index ? next : old,
                                    ),
                                  })
                                }
                              />
                              <Button
                                size="small"
                                onClick={() => {
                                  edit({
                                    ...draft,
                                    conditions: draft.conditions.filter(
                                      (_, i) => i !== index,
                                    ),
                                  });
                                  openSelection(
                                    draft.conditions.length > 1
                                      ? {
                                          type: "condition",
                                          index: Math.max(0, index - 1),
                                        }
                                      : { type: "overview" },
                                  );
                                  if (draft.conditions.length === 1) {
                                    setDetailOpen(false);
                                    requestAnimationFrame(() =>
                                      flowScroll.current
                                        ?.querySelector<HTMLElement>(
                                          "[data-add-condition]",
                                        )
                                        ?.focus(),
                                    );
                                  }
                                }}
                              >
                                Remove condition
                              </Button>
                            </div>
                          ) : null,
                        )}

                        <div
                          data-flow-editor
                          aria-label="Step properties"
                          hidden={selectedFlow.type !== "step"}
                          {...stylex.props(
                            selectedFlow.type !== "step" && styles.hidden,
                          )}
                        >
                          {(() => {
                            const index = Math.min(
                              selectedStep,
                              draft.steps.length - 1,
                            );
                            const step = draft.steps[index];
                            return step ? (
                              <div {...stylex.props(styles.card)}>
                                <div {...stylex.props(styles.row)}>
                                  <Text size="small">{index + 1}.</Text>
                                  <StepPicker
                                    step={step}
                                    steps={draft.steps}
                                    index={index}
                                    change={(steps) =>
                                      edit({ ...draft, steps })
                                    }
                                  />
                                  <StepActions
                                    steps={draft.steps}
                                    index={index}
                                    error={setError}
                                    extract={
                                      atCapacity
                                        ? undefined
                                        : () => {
                                            const result = extractActionBlock(
                                              draft,
                                              index,
                                              crypto.randomUUID(),
                                            );
                                            if (result.type === "unavailable") {
                                              setError(result.reason);
                                              return;
                                            }
                                            setDrafts((current) =>
                                              editActionDraft(
                                                editActionDraft(
                                                  current,
                                                  result.child,
                                                ),
                                                result.parent,
                                              ),
                                            );
                                            setNotice(
                                              "Save the reusable action before saving this one.",
                                            );
                                          }
                                    }
                                    change={(steps, selected) => {
                                      edit({ ...draft, steps });
                                      setSelectedStep(selected);
                                    }}
                                  />
                                  {([-1, 1] as const).map((delta) => (
                                    <IconButton
                                      key={delta}
                                      label={`Move step ${index + 1} ${delta < 0 ? "up" : "down"}`}
                                      title={
                                        delta < 0 ? "Move up" : "Move down"
                                      }
                                      disabled={
                                        !stepGroups.some(
                                          (g) =>
                                            g.parent ===
                                              stepGroups.find(
                                                (g) => g.start === index,
                                              )?.parent &&
                                            (delta < 0
                                              ? g.start < index
                                              : g.start > index),
                                        )
                                      }
                                      onClick={() => {
                                        const current = stepGroups.find(
                                          (g) => g.start === index,
                                        );
                                        if (!current) return;
                                        const siblings = stepGroups.filter(
                                          (g) => g.parent === current.parent,
                                        );
                                        const target =
                                          siblings[
                                            siblings.indexOf(current) + delta
                                          ];
                                        if (!target) return;
                                        const moved = reorderAutomationStep(
                                          draft.steps,
                                          index,
                                          target.start,
                                          delta < 0 ? "before" : "after",
                                        );
                                        if (moved) {
                                          edit({
                                            ...draft,
                                            steps: moved.steps,
                                          });
                                          setSelectedStep(moved.index);
                                        }
                                      }}
                                    >
                                      {delta < 0 ? (
                                        <ArrowUp size={14} />
                                      ) : (
                                        <ArrowDown size={14} />
                                      )}
                                    </IconButton>
                                  ))}
                                  <IconButton
                                    label={
                                      isAutomationBlock(step.type)
                                        ? `Remove block ${index + 1} and its branches`
                                        : `Remove step ${index + 1}`
                                    }
                                    title={
                                      isAutomationBlock(step.type)
                                        ? "Remove group and its steps"
                                        : "Remove step"
                                    }
                                    disabled={
                                      !removeAutomationStep(draft.steps, index)
                                        ?.length
                                    }
                                    onClick={() => {
                                      const next = removeAutomationStep(
                                        draft.steps,
                                        index,
                                      );
                                      if (!next?.length) return;
                                      edit({ ...draft, steps: next });
                                      setSelectedStep(
                                        Math.max(
                                          0,
                                          ...stepGroups
                                            .filter((g) => g.start < index)
                                            .map((g) => g.start),
                                        ),
                                      );
                                    }}
                                  >
                                    <Trash2 size={14} />
                                  </IconButton>
                                </div>
                                <StepEditor
                                  key={`${draft.id}:${index}`}
                                  accounts={accounts}
                                  kickBot={kickBot}
                                  youtubeBot={youtubeBot}
                                  twitchBot={twitchBot}
                                  step={step}
                                  bindingPaths={bindingPaths(
                                    draft.steps.slice(0, index),
                                  )}
                                  variables={[
                                    ...new Set([
                                      ...(state?.valueReferences ?? []),
                                      ...conditionReferences.map(
                                        (ref) => ref.name,
                                      ),
                                      ...savedActions.flatMap((item) =>
                                        item.definition.steps.flatMap(
                                          (caller) =>
                                            (caller.type === "call" ||
                                              caller.type === "enqueue") &&
                                            caller.automationId === draft.id
                                              ? Object.keys(
                                                  caller.arguments ?? {},
                                                ).map((name) => `arg.${name}`)
                                              : [],
                                        ),
                                      ),
                                      ...automationFieldSuggestions(
                                        draft.steps,
                                        index,
                                        savedActions,
                                      ),
                                    ]),
                                  ]}
                                  catalog={catalog}
                                  client={client}
                                  active={
                                    active && online && view === "actions"
                                  }
                                  definitions={
                                    step.type === "core-control"
                                      ? savedActions.map(
                                          (action) =>
                                            state?.definitions.find(
                                              (live) =>
                                                live.definition.id ===
                                                action.definition.id,
                                            ) ?? action,
                                        )
                                      : savedActions
                                  }
                                  change={(next) =>
                                    edit({
                                      ...draft,
                                      steps: draft.steps.map((old, i) =>
                                        i === index
                                          ? { ...next, stepId: old.stepId }
                                          : old,
                                      ),
                                    })
                                  }
                                />
                                <Section title="Comment" open={false}>
                                  <Textarea
                                    aria-label={`Step ${index + 1} comment`}
                                    placeholder="Explain what this step does…"
                                    maxLength={2000}
                                    value={step.comment ?? ""}
                                    onChange={(event) =>
                                      edit({
                                        ...draft,
                                        steps: draft.steps.map((old, i) =>
                                          i === index
                                            ? {
                                                ...old,
                                                comment: event.target.value,
                                              }
                                            : old,
                                        ),
                                      })
                                    }
                                  />
                                </Section>
                              </div>
                            ) : null;
                          })()}
                        </div>
                        <div
                          data-flow-editor
                          aria-label="Queue and cooldowns"
                          hidden={selectedFlow.type !== "settings"}
                          {...stylex.props(
                            styles.stack,
                            selectedFlow.type !== "settings" && styles.hidden,
                          )}
                        >
                          <Field
                            layout="row"
                            xstyle={automationForm.field}
                            label="Queue name"
                          >
                            <Input
                              aria-label="Queue name"
                              value={draft.queue}
                              onChange={(e) =>
                                edit({ ...draft, queue: e.target.value })
                              }
                            />
                          </Field>
                          <Field
                            layout="row"
                            xstyle={automationForm.field}
                            label="Priority"
                          >
                            <Select
                              aria-label="Queue priority"
                              value={draft.queuePriority ?? "normal"}
                              options={[
                                { value: "normal", label: "Normal" },
                                {
                                  value: "high",
                                  label: "High · Up to 5 minutes ahead",
                                },
                              ]}
                              onValueChange={(value) =>
                                edit({
                                  ...draft,
                                  queuePriority:
                                    value === "high" ? "high" : "normal",
                                })
                              }
                            />
                          </Field>
                          <NumberField
                            xstyle={automationForm.number}
                            label="Global cooldown"
                            unit="sec"
                            value={draft.cooldownSeconds}
                            min={0}
                            max={86400}
                            step={1}
                            change={(cooldownSeconds) =>
                              edit({ ...draft, cooldownSeconds })
                            }
                          />
                          <NumberField
                            xstyle={automationForm.number}
                            label="Per-viewer cooldown"
                            unit="sec"
                            value={draft.userCooldownSeconds}
                            min={0}
                            max={86400}
                            step={1}
                            change={(userCooldownSeconds) =>
                              edit({ ...draft, userCooldownSeconds })
                            }
                          />
                        </div>
                        <div
                          data-flow-editor
                          aria-label="Test inputs"
                          hidden={selectedFlow.type !== "test"}
                          {...stylex.props(
                            styles.stack,
                            selectedFlow.type !== "test" && styles.hidden,
                          )}
                        >
                          {draft.argumentSchema &&
                            Object.keys(draft.argumentSchema).length > 0 && (
                              <ActionArgumentInputs
                                schema={draft.argumentSchema}
                                entries={session?.argumentInputs}
                                change={(argumentInputs) =>
                                  updateInputs({ argumentInputs })
                                }
                              />
                            )}
                          {!actionInputs.ok && (
                            <Text role="alert" tone="danger" size="small">
                              {actionInputs.error}
                            </Text>
                          )}
                          {(() => {
                            const trigger = exampleTrigger;
                            const fields =
                              trigger?.type === "obs"
                                ? automationObsTriggerFields(trigger.event).map(
                                    (field) => ({
                                      ...field,
                                      example:
                                        field.name === "scene" && trigger.scene
                                          ? trigger.scene
                                          : field.example,
                                    }),
                                  )
                                : trigger?.type === "event"
                                  ? (catalog?.events.find(
                                      (item) =>
                                        item.event === trigger.event &&
                                        item.source === trigger.source &&
                                        item.twitchReward?.event ===
                                          trigger.twitchReward?.event &&
                                        item.twitchPowerUp?.event ===
                                          trigger.twitchPowerUp?.event &&
                                        isTwitchGiftBombPreset(
                                          item.twitchNotification,
                                        ) ===
                                          isTwitchGiftBombPreset(
                                            trigger.twitchNotification,
                                          ) &&
                                        item.twitchHypeTrain?.event ===
                                          trigger.twitchHypeTrain?.event &&
                                        Boolean(item.twitchStreamUpdate) ===
                                          Boolean(trigger.twitchStreamUpdate),
                                    )?.fields ?? [])
                                  : [
                                      {
                                        name: "name",
                                        label: "Viewer name",
                                        type: "string" as const,
                                        example: "Alex",
                                      },
                                      ...(draft.triggers.some(
                                        (item) =>
                                          item.type === "chat" &&
                                          item.provider !== "youtube",
                                      )
                                        ? [
                                            {
                                              name: "username",
                                              label:
                                                "Provider username (optional)",
                                              type: "string" as const,
                                              example: "alex_login",
                                            },
                                          ]
                                        : []),
                                      {
                                        name: "args",
                                        label: "Command arguments",
                                        type: "string" as const,
                                        example: "",
                                      },
                                    ];
                            return (
                              <>
                                <Button
                                  size="small"
                                  onClick={() =>
                                    setSample(
                                      JSON.stringify(
                                        automationTriggerExample(
                                          trigger,
                                          draft.conditions,
                                          fields,
                                        ),
                                        null,
                                        2,
                                      ),
                                    )
                                  }
                                >
                                  Use example fields
                                </Button>
                                {sampleValues &&
                                  fields.map((field) => (
                                    <Field
                                      layout="row"
                                      xstyle={automationForm.field}
                                      key={field.name}
                                      label={field.label}
                                    >
                                      {"optional" in field &&
                                      field.optional &&
                                      field.type === "boolean" &&
                                      sampleValues[field.name] === undefined ? (
                                        <Text size="small" tone="muted">
                                          Not supplied / edit in Advanced sample
                                          JSON
                                        </Text>
                                      ) : field.type === "array" ||
                                        field.type === "object" ? (
                                        <Text size="small" tone="muted">
                                          {sampleValues[field.name] === null
                                            ? "No value"
                                            : field.type === "array"
                                              ? "Collection"
                                              : "Object"}{" "}
                                          / edit in Advanced sample JSON
                                        </Text>
                                      ) : field.type === "boolean" ? (
                                        <CheckboxField
                                          label={field.label}
                                          checked={
                                            sampleValues[field.name] === true
                                          }
                                          onCheckedChange={(value) =>
                                            setSample(
                                              JSON.stringify(
                                                {
                                                  ...sampleValues,
                                                  [field.name]: value,
                                                },
                                                null,
                                                2,
                                              ),
                                            )
                                          }
                                        />
                                      ) : (
                                        <Input
                                          type={
                                            field.type === "number"
                                              ? "number"
                                              : "text"
                                          }
                                          value={sampleScalarText(
                                            sampleValues[field.name],
                                          )}
                                          placeholder={
                                            (trigger?.type === "obs" ||
                                              ("optional" in field &&
                                                field.optional)) &&
                                            sampleValues[field.name] ===
                                              undefined
                                              ? "Not supplied"
                                              : undefined
                                          }
                                          onChange={(event) =>
                                            setSample(
                                              JSON.stringify(
                                                {
                                                  ...sampleValues,
                                                  [field.name]:
                                                    field.type === "number"
                                                      ? Number(
                                                          event.target.value,
                                                        )
                                                      : event.target.value,
                                                },
                                                null,
                                                2,
                                              ),
                                            )
                                          }
                                        />
                                      )}
                                    </Field>
                                  ))}
                              </>
                            );
                          })()}
                          <Section title="Advanced sample JSON" open={false}>
                            <Field label="Sample fields">
                              <Textarea
                                aria-label="Sample fields"
                                rows={3}
                                value={sample}
                                onChange={(e) => setSample(e.target.value)}
                              />
                            </Field>
                          </Section>
                          <PreviewDebugger
                            key={`debug:${draft.id}`}
                            client={client}
                            definition={draft}
                            revision={revision}
                            fields={sampleValues}
                            actionArguments={
                              actionInputs.ok ? actionInputs.values : undefined
                            }
                            disabled={
                              disabled || dirty || !selected || !actionInputs.ok
                            }
                          />
                          <AutomationTriggerTest
                            key={draft.id}
                            client={client}
                            definition={draft}
                            exampleTrigger={exampleTrigger}
                            revision={revision}
                            fields={sampleValues}
                            disabled={disabled || dirty || !selected}
                          />
                          {!sampleValues && (
                            <Text role="alert" size="small" tone="danger">
                              Fix the sample JSON to preview.
                            </Text>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                  <div {...stylex.props(styles.actions)}>
                    <div {...stylex.props(styles.footerStatus)}>
                      {error && (
                        <Text size="small" tone="danger" role="alert">
                          {error}
                        </Text>
                      )}
                      {problems.length > 0 && (
                        <Button
                          size="small"
                          variant="danger"
                          data-flow-target="problems-"
                          onClick={() => openSelection({ type: "problems" })}
                        >
                          <TriangleAlert size={14} />
                          {problems.length}{" "}
                          {problems.length === 1 ? "problem" : "problems"} to
                          fix
                        </Button>
                      )}
                      {notice && (
                        <Text as="output" size="small">
                          {notice}
                        </Text>
                      )}
                      <div {...stylex.props(styles.saveIndicators)}>
                        <SaveStatus
                          state={
                            saving ? "saving" : dirty ? "unsaved" : "saved"
                          }
                        />
                        <AutomationBadge
                          kind={{
                            entity: "definition",
                            type: selectedLive?.enabled
                              ? "enabled"
                              : "disabled",
                          }}
                        />
                      </div>
                    </div>
                    <Button
                      size="small"
                      disabled={
                        disabled ||
                        !dirty ||
                        !!validation ||
                        workspace?.deployment.status === "pending"
                      }
                      variant="primary"
                      onClick={() =>
                        void action(async () => {
                          await saveDraft(
                            {
                              definition: parseEditorAction(draft),
                              expectedRevision: revision,
                            },
                            session!.generation,
                          );
                          setNotice("");
                        })
                      }
                    >
                      <Save size={14} aria-hidden="true" /> Save
                    </Button>
                    <Button
                      size="small"
                      disabled={
                        disabled ||
                        dirty ||
                        !selected ||
                        !sampleValues ||
                        !actionInputs.ok
                      }
                      title={
                        !actionInputs.ok
                          ? "Open Test to fill in the action arguments"
                          : undefined
                      }
                      onClick={() =>
                        void action(async () => {
                          const result = await client.request(
                            "/api/automation-drafts/preview",
                            {
                              id: draft.id,
                              expectedRevision: revision,
                              requestId: crypto.randomUUID(),
                              fields: sampleValues!,
                              ...(actionInputs.ok &&
                                actionInputs.values && {
                                  arguments: actionInputs.values,
                                }),
                            },
                          );
                          setInspectedRun(result.runId);
                          setView("runs");
                          setNotice(
                            "Preview queued. Live output stays unchanged.",
                          );
                        })
                      }
                    >
                      <FlaskConical size={14} aria-hidden="true" /> Preview
                      steps
                    </Button>
                    <Button
                      size="small"
                      disabled={
                        disabled ||
                        !selectedLive?.enabled ||
                        !selectedLive.definition.triggers.some(
                          isCallableManualTrigger,
                        ) ||
                        !actionInputs.ok
                      }
                      title={
                        !actionInputs.ok
                          ? "Open Test to fill in the action arguments"
                          : !selectedLive?.definition.triggers.some(
                                isCallableManualTrigger,
                              )
                            ? "Deploy an action with an enabled manual trigger"
                            : undefined
                      }
                      onClick={() =>
                        void action(async () => {
                          const result = await client.request(
                            "/api/automations/run",
                            {
                              id: draft.id,
                              expectedRevision: selectedLive!.revision,
                              requestId: crypto.randomUUID(),
                              dryRun: false,
                              fields: {},
                              ...(actionInputs.ok &&
                                actionInputs.values && {
                                  arguments: actionInputs.values,
                                }),
                            },
                          );
                          setInspectedRun(result.runId);
                          setView("runs");
                          setNotice("Run queued.");
                        })
                      }
                    >
                      <Play size={14} aria-hidden="true" /> Run live
                    </Button>
                    {dirty && (
                      <Button
                        size="small"
                        variant="quiet"
                        onClick={() => {
                          setDrafts((current) =>
                            discardActionDraft(current, draft.id, selected),
                          );
                        }}
                      >
                        <Undo2 size={14} aria-hidden="true" /> Discard
                      </Button>
                    )}
                  </div>
                </section>
              )}
            </section>
          </div>
          <div
            hidden={view !== "commands"}
            {...stylex.props(
              styles.actionView,
              view !== "commands" && styles.hidden,
            )}
          >
            <AutomationCommands
              actions={actionEntries}
              canCreate={!atCapacity && recovered}
              active={active && view === "commands"}
              client={client}
              online={online && !busy}
              onChange={(definition) => {
                setDrafts((current) => {
                  return editDirectoryAction(
                    current,
                    definition,
                    workspace?.saved.find(
                      (item) => item.definition.id === definition.id,
                    ),
                  );
                });
              }}
              onEdit={openAction}
              onCreate={createAction}
            />
          </div>
          <div
            hidden={view !== "audience"}
            {...stylex.props(
              styles.actionView,
              view !== "audience" && styles.hidden,
            )}
          >
            <AudienceWorkspace
              accounts={accounts}
              client={client}
              active={active && view === "audience"}
              online={online}
              definitions={actionEntries.map((entry) => entry.definition)}
              canCreateAction={!atCapacity && recovered}
              onSelectAction={openAction}
              onCreateRewardAction={(reward, provider) => {
                if (!atCapacity && recovered)
                  setRecipe({ kind: "reward", rewardId: reward.id, provider });
              }}
            />
          </div>
          {exporting && active && (
            <ExportActions
              definitions={savedActions.map((item) => item.definition)}
              onClose={() => setExporting(false)}
              onExport={download}
            />
          )}
          {recipe && (
            <AutomationRecipeDialog
              client={client}
              kind={recipe.kind}
              initialRewardId={recipe.rewardId}
              initialProvider={recipe.provider}
              catalog={catalog}
              onClose={() => setRecipe(null)}
              onCreate={(definition, fields) => {
                if (atCapacity || !recovered) return;
                setDrafts((current) => {
                  const next = editActionDraft(current, definition);
                  return {
                    ...next,
                    sessions: {
                      ...next.sessions,
                      [definition.id]: {
                        ...next.sessions[definition.id],
                        sample: JSON.stringify(fields, null, 2),
                      },
                    },
                  };
                });
                setRecipe(null);
                setView("actions");
                openSelection({ type: "test" });
                setQuery("");
                setFavoritesOnly(false);
                setNotice("Draft created. Save it before enabling.");
              }}
            />
          )}
          {view === "runs" && state && (
            <div {...stylex.props(styles.sharing)}>
              <AutomationMonitor
                client={client}
                state={state}
                disabled={disabled}
                active={active && online}
                action={action}
                selected={inspectedRun}
                onSelect={setInspectedRun}
              />
            </div>
          )}
          <div
            hidden={view !== "sharing"}
            {...stylex.props(
              styles.sharingWorkspace,
              view !== "sharing" && styles.hidden,
            )}
          >
            <SharingWorkspace
              value={sharingView}
              change={setSharingView}
              panels={{
                sounds: (
                  <AutomationAudioLibrary
                    embedded
                    client={client}
                    active={
                      active &&
                      online &&
                      view === "sharing" &&
                      sharingView === "sounds"
                    }
                    disabled={disabled}
                  />
                ),
                controls: (
                  <AutomationControls
                    embedded
                    active={
                      active &&
                      online &&
                      view === "sharing" &&
                      sharingView === "controls"
                    }
                    client={client}
                    actions={(state?.definitions ?? [])
                      .filter((item) =>
                        item.definition.triggers.some(isCallableManualTrigger),
                      )
                      .map((item) => ({
                        id: item.definition.id,
                        name: item.definition.name,
                        enabled: item.enabled,
                        revision: item.revision,
                        requiresArguments: requiresActionArguments(
                          item.definition.argumentSchema,
                        ),
                      }))}
                    disabled={disabled}
                  />
                ),
                midi: (
                  <AutomationMidi
                    embedded
                    active={
                      active &&
                      online &&
                      view === "sharing" &&
                      sharingView === "midi"
                    }
                    client={client}
                    definitions={state?.definitions ?? []}
                    disabled={disabled}
                  />
                ),
                quotes: (
                  <Quotes
                    embedded
                    active={
                      active &&
                      online &&
                      view === "sharing" &&
                      sharingView === "quotes"
                    }
                    client={client}
                    disabled={disabled}
                  />
                ),
                values: (
                  <>
                    <Values
                      providers={[
                        ...new Set(
                          accounts
                            .filter((account) => account.status === "connected")
                            .map((account) => account.provider),
                        ),
                      ]}
                      embedded
                      client={client}
                      disabled={disabled}
                      active={
                        active &&
                        online &&
                        view === "sharing" &&
                        sharingView === "values"
                      }
                    />
                    {metrics && run && (
                      <MetricsPanel
                        snapshot={metrics}
                        run={run}
                        disabled={disabled}
                      />
                    )}
                  </>
                ),
                import: (
                  <ImportActions
                    drafts={savedActions}
                    text={packageText}
                    change={setPackageText}
                    disabled={disabled}
                    importBundle={(bundle) =>
                      void action(async () => {
                        await client.request(
                          "/api/automation-drafts/import",
                          bundle,
                        );
                        setPackageText("");
                        setNotice("Import saved. New actions are disabled.");
                      })
                    }
                  />
                ),
              }}
            />
          </div>
          {(view !== "actions" || !draft) && (error || state?.error) && (
            <Text role="alert" tone="danger">
              {error || state?.error}
            </Text>
          )}
          {(view !== "actions" || !draft) && notice && (
            <Text as="output">{notice}</Text>
          )}
        </Fieldset>
      </div>
    </AutomationCatalogProvider>
  );
});
const styles = stylex.create({
  root: { display: "flex", flex: 1, minHeight: 0, minWidth: 0 },
  hidden: { display: "none" },
  page: {
    display: "flex",
    flexDirection: "column",
    gap: space.md,
    flex: 1,
    minHeight: 0,
    minWidth: 0,
    borderWidth: 0,
    paddingBlock: space.lg,
    paddingInline: space.lg,
    marginBlock: 0,
    marginInline: 0,
    overflow: "hidden",
  },
  workspaceHeader: {
    paddingInlineStart: space.lg,
    display: "flex",
    alignItems: "center",
    gap: space.xl,
    flexWrap: "wrap",
    flexShrink: 0,
  },
  title: {
    marginBlock: 0,
    marginInline: 0,
    fontSize: 16,
    fontWeight: 600,
    letterSpacing: -0.3,
  },
  actionView: {
    display: "flex",
    flexDirection: "column",
    flex: 1,
    minHeight: 0,
    gap: space.md,
  },
  start: {
    width: "100%",
    maxWidth: 470,
    minWidth: 0,
    marginInline: "auto",
    overflowY: "auto",
    display: "flex",
    flexDirection: "column",
    gap: space.lg,
    paddingBlock: "clamp(20px, 9vh, 96px) 20px",
    paddingInline: space.section,
  },
  library: {
    display: "flex",
    flexDirection: "column",
    gap: 0,
    minWidth: 0,
    minHeight: 0,
    overflow: "auto",
    borderInlineEndWidth: 1,
    borderInlineEndStyle: "solid",
    borderInlineEndColor: colors["--line"],
  },
  libraryMeta: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: space.sm,
  },
  enabled: { color: colors["--success"] },
  editor: {
    containerName: "automation-builder",
    containerType: "inline-size",
    display: "flex",
    flexDirection: "column",
    gap: 0,
    minWidth: 0,
    minHeight: 0,
  },
  panelHeader: {
    minHeight: 48,
    flexShrink: 0,
    paddingInline: space.md,
    paddingBlock: space.sm,
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors["--line"],
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.md,
  },

  sharingWorkspace: {
    display: "flex",
    flexDirection: "column",
    flex: 1,
    minHeight: 0,
    minWidth: 0,
  },
  sharing: { flex: 1, minHeight: 0, overflow: "auto" },

  workspace: {
    display: "grid",
    gridTemplateColumns: {
      default: "240px minmax(0, 1fr)",
      "@media (max-width: 1000px)": "210px minmax(0, 1fr)",
      "@media (max-width: 650px)": "minmax(0, 1fr)",
    },
    gap: 0,
    alignItems: "stretch",
    flex: 1,
    minHeight: 0,
    overflow: { default: "hidden", "@media (max-width: 650px)": "auto" },
  },
  libraryButton: {
    flexDirection: "column",
    alignItems: "stretch",
    justifyContent: "flex-start",
    minWidth: 0,
    width: "100%",
    height: "auto",
    textAlign: "left",
    paddingBlock: space.md,
    paddingInlineStart: space.sm,
    paddingInlineEnd: 40,
    gap: space.sm,
    borderRadius: 0,
  },
  libraryTitle: {
    display: "flex",
    alignItems: "center",
    gap: space.sm,
    minWidth: 0,
  },
  libraryName: {
    maxWidth: "100%",
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  catalogToggle: {
    position: "absolute",
    right: space.sm,
    top: "50%",
    transform: "translateY(-50%)",
  },
  catalogItem: {
    position: "relative",
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors["--line"],
  },
  selectedItem: { backgroundColor: colors["--hover"] },
  inlineSelect: {
    width: "auto",
    minWidth: 150,
    maxWidth: "100%",
    flex: "0 1 auto",
  },
  row: {
    display: "flex",
    alignItems: "center",
    gap: space.sm,
    flexWrap: "wrap",
    minWidth: 0,
  },
  flowToolbar: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    paddingInline: space.md,
    paddingBlock: space.xs,
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors["--line"],
  },
  settingsSummary: {
    justifyContent: "flex-start",
    fontSize: 11,
    flexShrink: 0,
    textAlign: "left",
  },
  flowWorkspace: {
    display: "grid",
    gridTemplateColumns: {
      default: "minmax(220px, 1fr) minmax(280px, 1fr)",
      "@container automation-builder (max-width: 640px)": "minmax(0, 1fr)",
    },
    flex: 1,
    minHeight: 0,
    minWidth: 0,
  },
  flow: {
    scrollPaddingTop: 112,
    overflow: "auto",
    minWidth: 0,
    paddingInline: space.md,
    paddingBottom: space.lg,
  },
  inspector: {
    display: {
      default: "flex",
      "@container automation-builder (max-width: 640px)": "none",
    },
    flexDirection: "column",
    minWidth: 0,
    minHeight: 0,
    borderInlineStartWidth: 1,
    borderInlineStartStyle: "solid",
    borderInlineStartColor: colors["--line"],
  },
  inspectorOpen: { display: "flex" },
  inspectorHeader: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: space.sm,
    paddingBlock: space.md,
    paddingInline: space.md,
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors["--line"],
  },
  inspectorBody: {
    overflow: "auto",
    minHeight: 0,
    paddingBlock: space.md,
    paddingInline: space.md,
    display: "flex",
    flexDirection: "column",
    gap: space.md,
  },
  hideNarrow: {
    display: {
      default: null,
      "@container automation-builder (max-width: 640px)": "none",
    },
  },
  back: {
    display: {
      default: "none",
      "@container automation-builder (max-width: 640px)": "inline-flex",
    },
  },
  problemPanel: {
    borderInlineStartWidth: 2,
    borderInlineStartStyle: "solid",
    borderInlineStartColor: colors["--danger"],
    paddingInlineStart: space.sm,
  },
  problemButton: {
    justifyContent: "flex-start",
    textAlign: "left",
    whiteSpace: "normal",
    overflowWrap: "anywhere",
    fontSize: 11,
  },
  actionHeader: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr) repeat(4, auto)",
  },
  nameField: {
    gridTemplateColumns: "auto minmax(0, 1fr)",
    gap: space.md,
    minWidth: 0,
  },
  nameWithError: { gridTemplateRows: "subgrid", gridRow: "1 / span 2" },
  libraryBody: {
    display: "flex",
    flexDirection: "column",
    gap: space.xs,
    overflow: "auto",
    minHeight: 0,
    paddingBlock: space.sm,
    paddingInline: space.sm,
  },

  panelFooter: {
    flexShrink: 0,
    paddingBlock: space.sm,
    paddingInline: space.xs,
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors["--line"],
  },
  addStep: { width: "100%" },
  stack: { display: "flex", flexDirection: "column", gap: space.sm },
  card: {
    display: "flex",
    flexDirection: "column",
    gap: space.sm,
    paddingBlock: space.md,
    paddingInline: space.md,
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors["--line"],
    borderRadius: 0,
    marginBottom: space.sm,
  },
  saveIndicators: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: space.md,
  },
  footerStatus: {
    flex: "1 1 auto",
    display: "flex",
    flexDirection: "column",
    gap: space.xs,
    overflowWrap: "anywhere",
  },

  actions: {
    position: "sticky",
    bottom: 0,
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: space.sm,
    backgroundColor: colors["--panel"],
    paddingBlock: space.sm,
    paddingInline: space.md,
    flexShrink: 0,
    minHeight: 48,
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors["--line"],
  },
});
