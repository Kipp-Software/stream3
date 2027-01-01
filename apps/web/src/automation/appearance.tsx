import { automationTriggerCatalog, extendCatalog } from "@stream3/contracts";
import * as stylex from "@stylexjs/stylex";
import {
  FileText,
  Calculator,
  Repeat,
  Shuffle,
  Type,
  Hash,
  ToggleLeft,
  FlaskConical,
  Bell,
  Volume2,
  Piano,
  Braces,
  Check,
  CircleDashed,
  Clock,
  GitBranch,
  Layers,
  ListOrdered,
  MessageSquare,
  Monitor,
  MousePointer2,
  Pause,
  Play,
  Square,
  TriangleAlert,
  Workflow,
  ArrowRightFromLine,
  Hourglass,
  Circle,
  Pencil,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type {
  AutomationRunSummary,
  AutomationStep,
  AutomationPlanStep,
  AutomationDefinition,
} from "@stream3/contracts";
import { colors, space } from "../ui/tokens.stylex";

type Tone =
  | "neutral"
  | "external"
  | "logic"
  | "data"
  | "warning"
  | "danger"
  | "success";
type Appearance = { icon: LucideIcon; label: string; tone: Tone };
export const stepAppearance = {
  script: { icon: Braces, label: "TypeScript action", tone: "logic" },
  core: { icon: Zap, label: "Core", tone: "data" },
  points: { icon: Hash, label: "Points", tone: "data" },
  "core-control": { icon: Workflow, label: "Runtime control", tone: "logic" },
  elgato: { icon: Monitor, label: "Elgato", tone: "external" },
  "core-desktop": { icon: Monitor, label: "Desktop", tone: "external" },
  signal: { icon: Zap, label: "Signal", tone: "logic" },
  try: { icon: GitBranch, label: "Try", tone: "logic" },
  catch: { icon: TriangleAlert, label: "Recovery", tone: "warning" },
  foreach: { icon: ListOrdered, label: "For each", tone: "logic" },
  while: { icon: Repeat, label: "While", tone: "logic" },
  break: { icon: ArrowRightFromLine, label: "Break loop", tone: "logic" },
  continue: { icon: Repeat, label: "Continue loop", tone: "logic" },
  log: { icon: FileText, label: "Log", tone: "data" },
  "first-words-reset": {
    icon: Monitor,
    label: "Reset First Words",
    tone: "external",
  },
  "obs-request": { icon: Monitor, label: "Engine request", tone: "external" },
  "obs-read": { icon: Monitor, label: "Read production state", tone: "data" },
  calculate: { icon: Calculator, label: "Calculate value", tone: "data" },
  repeat: { icon: Repeat, label: "Repeat", tone: "logic" },
  switch: { icon: GitBranch, label: "Switch", tone: "logic" },
  case: { icon: GitBranch, label: "Case", tone: "logic" },
  default: { icon: GitBranch, label: "Default", tone: "logic" },
  random: { icon: Shuffle, label: "Choose randomly", tone: "logic" },
  choice: { icon: Shuffle, label: "Choice", tone: "logic" },
  quote: { icon: MessageSquare, label: "Manage quotes", tone: "data" },
  midi: { icon: Piano, label: "Send MIDI", tone: "external" },
  audio: { icon: Volume2, label: "Play audio", tone: "external" },
  "streamlabs-wheel": {
    icon: Shuffle,
    label: "Spin Streamlabs wheel",
    tone: "external",
  },
  discord: { icon: MessageSquare, label: "Send Discord", tone: "external" },
  http: { icon: Zap, label: "HTTP request", tone: "external" },
  platform: { icon: Zap, label: "Platform action", tone: "external" },
  obs: { icon: Monitor, label: "Control production", tone: "external" },
  chat: { icon: MessageSquare, label: "Send chat", tone: "external" },
  alert: { icon: Bell, label: "Published alert", tone: "external" },
  delay: { icon: Clock, label: "Wait", tone: "warning" },
  value: { icon: Braces, label: "Save value", tone: "data" },
  if: { icon: GitBranch, label: "If", tone: "logic" },
  else: { icon: GitBranch, label: "Otherwise", tone: "logic" },
  end: { icon: Square, label: "End block", tone: "logic" },
  condition: { icon: GitBranch, label: "Condition", tone: "logic" },
  call: { icon: Workflow, label: "Inline action", tone: "logic" },
  enqueue: {
    icon: ArrowRightFromLine,
    label: "Queued action",
    tone: "external",
  },
  stop: { icon: Square, label: "Stop run", tone: "neutral" },
} satisfies Record<AutomationStep["type"], Appearance>;
const planAppearance = {
  ...stepAppearance,
  "foreach-enter": {
    icon: ListOrdered,
    label: "Capture collection",
    tone: "logic",
  },
  "foreach-item": { icon: ListOrdered, label: "Next item", tone: "logic" },
  "foreach-exit": { icon: ListOrdered, label: "End collection", tone: "logic" },
  "try-enter": {
    icon: GitBranch,
    label: "Begin recovery block",
    tone: "logic",
  },
  "try-exit": { icon: GitBranch, label: "End recovery block", tone: "logic" },
  "while-limit": { icon: Repeat, label: "Loop limit", tone: "logic" },
  "random-jump": { icon: Shuffle, label: "Choose branch", tone: "logic" },
  "switch-jump": { icon: GitBranch, label: "Match case", tone: "logic" },
  jump: { icon: GitBranch, label: "Branch", tone: "logic" },
  "scope-enter": { icon: Workflow, label: "Enter action", tone: "logic" },
  "scope-exit": { icon: Workflow, label: "Return result", tone: "logic" },
} satisfies Record<AutomationPlanStep["type"], Appearance>;
const triggers = extendCatalog(automationTriggerCatalog, {
  cron: { icon: Clock, tone: "logic" },
  obs: { icon: Monitor, tone: "external" },
  value: { icon: Braces, tone: "data" },
  manual: { icon: MousePointer2, tone: "neutral" },
  chat: { icon: MessageSquare, tone: "external" },
  event: { icon: Zap, tone: "external" },
  timer: { icon: Clock, tone: "warning" },
} satisfies Record<
  AutomationDefinition["triggers"][number]["type"],
  Omit<Appearance, "label">
>);
const states = {
  waiting: { icon: Hourglass, label: "Waiting", tone: "warning" },
  queued: { icon: CircleDashed, label: "Queued", tone: "neutral" },
  running: { icon: Play, label: "Running", tone: "external" },
  completed: { icon: Check, label: "Completed", tone: "success" },
  cancelled: { icon: Square, label: "Cancelled", tone: "neutral" },
  failed: { icon: TriangleAlert, label: "Failed", tone: "danger" },
  interrupted: { icon: TriangleAlert, label: "Interrupted", tone: "warning" },
} satisfies Record<AutomationRunSummary["status"], Appearance>;
const decisions: Record<string, Appearance> = {
  "show-mode": { icon: Circle, label: "Show mode", tone: "warning" },
  admitted: { icon: Check, label: "Admitted", tone: "success" },
  preview: { icon: FlaskConical, label: "Preview", tone: "logic" },
  cooldown: { icon: Clock, label: "Cooldown", tone: "warning" },
  disabled: { icon: Circle, label: "Disabled", tone: "neutral" },
  duplicate: { icon: Layers, label: "Duplicate", tone: "neutral" },
  trigger: { icon: Zap, label: "Trigger mismatch", tone: "neutral" },
  permission: {
    icon: TriangleAlert,
    label: "Viewer role denied",
    tone: "warning",
  },
  viewer: { icon: Circle, label: "Viewer mismatch", tone: "neutral" },
  arguments: {
    icon: TriangleAlert,
    label: "Invalid arguments",
    tone: "warning",
  },
  condition: { icon: GitBranch, label: "Condition not met", tone: "warning" },
};
const valueTypes = {
  array: { icon: Braces, label: "List", tone: "neutral" },
  object: { icon: Braces, label: "Object", tone: "neutral" },
  string: { icon: Type, label: "Text", tone: "data" },
  number: { icon: Hash, label: "Number", tone: "external" },
  boolean: { icon: ToggleLeft, label: "Boolean", tone: "logic" },
  null: { icon: Circle, label: "Empty", tone: "neutral" },
} satisfies Record<string, Appearance>;
export type AutomationBadgeKind =
  | { entity: "value"; type: keyof typeof valueTypes }
  | { entity: "decision"; type: string }
  | {
      entity: "step";
      type: AutomationPlanStep["type"] | AutomationStep["type"];
    }
  | {
      entity: "trigger";
      type: AutomationDefinition["triggers"][number]["type"];
    }
  | { entity: "definition"; type: "enabled" | "disabled" | "draft" }
  | { entity: "run"; type: AutomationRunSummary["status"] }
  | { entity: "queue"; type: "paused" | "sequential" | "parallel" };
const definitions = {
  enabled: { icon: Check, label: "Enabled", tone: "success" },
  disabled: { icon: Circle, label: "Disabled", tone: "neutral" },
  draft: { icon: Pencil, label: "Unsaved", tone: "warning" },
} satisfies Record<"enabled" | "disabled" | "draft", Appearance>;
export const stepTone = (type: AutomationStep["type"]) =>
  tones[stepAppearance[type].tone];
export function AutomationIcon({
  kind,
}: {
  kind: Extract<AutomationBadgeKind, { entity: "step" | "trigger" }>;
}) {
  const item =
    kind.entity === "step" ? planAppearance[kind.type] : triggers[kind.type];
  const Icon = item.icon;
  return (
    <span {...stylex.props(styles.icon, tones[item.tone])} aria-hidden="true">
      <Icon size={14} />
    </span>
  );
}
export function AutomationBadge({
  kind,
  count,
}: {
  kind: AutomationBadgeKind;
  count?: number;
}) {
  const item: Appearance =
    kind.entity === "value"
      ? valueTypes[kind.type]
      : kind.entity === "decision"
        ? (decisions[kind.type] ?? {
            icon: CircleDashed,
            label: kind.type,
            tone: "neutral",
          })
        : kind.entity === "step"
          ? planAppearance[kind.type]
          : kind.entity === "trigger"
            ? triggers[kind.type]
            : kind.entity === "run"
              ? states[kind.type]
              : kind.entity === "definition"
                ? definitions[kind.type]
                : kind.type === "paused"
                  ? { icon: Pause, label: "Paused", tone: "warning" }
                  : kind.type === "sequential"
                    ? {
                        icon: ListOrdered,
                        label: "Sequential",
                        tone: "neutral",
                      }
                    : { icon: Layers, label: "Parallel", tone: "logic" };
  const Icon = item.icon;
  return (
    <span {...stylex.props(styles.badge, tones[item.tone])}>
      <Icon size={13} aria-hidden="true" />
      {count !== undefined && <span>{count}</span>}
      {item.label}
    </span>
  );
}
export function AutomationIndicator({ label, icon: Icon, tone }: Appearance) {
  return (
    <span {...stylex.props(styles.badge, tones[tone])}>
      <Icon size={13} aria-hidden="true" />
      {label}
    </span>
  );
}
const styles = stylex.create({
  icon: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    width: 14,
    flexShrink: 0,
  },
  badge: {
    display: "inline-flex",
    alignItems: "center",
    gap: space.xs,
    fontSize: 11,
    whiteSpace: "nowrap",
    backgroundColor: "color-mix(in srgb, currentColor 9%, transparent)",
    paddingBlock: 2,
    paddingInline: 4,
    borderRadius: 3,
    fontWeight: 500,
    fontVariantNumeric: "tabular-nums",
  },
});
const tones = stylex.create({
  neutral: { color: colors["--muted"] },
  external: { color: colors["--info"] },
  logic: { color: colors["--logic"] },
  data: { color: colors["--data"] },
  warning: { color: colors["--warning"] },
  danger: { color: colors["--danger"] },
  success: { color: colors["--success"] },
});
