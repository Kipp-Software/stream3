import {
  automationValueTarget,
  isTwitchGiftBombPreset,
  twitchTitleError,
  isCustomObsRequest,
  ObsCustomRequestSchema,
  CommunityActionDefinitionSchema,
  automationObsConditions,
  automationObsFields,
  automationObsConditionKey,
  type AutomationDefinition,
  type AutomationCondition,
  type ApiOutput,
} from "@stream3/contracts";
import * as Schema from "effect/Schema";
import * as SchemaIssue from "effect/SchemaIssue";

export type FlowSelection =
  | { type: "step" | "trigger" | "condition"; index: number }
  | { type: "overview" | "settings" | "test" | "name" | "problems" };
export type FlowProblem = {
  message: string;
  path: readonly PropertyKey[];
  target: FlowSelection;
};

export function normalizeFlowSelection(
  selection: FlowSelection,
  definition: AutomationDefinition,
): FlowSelection {
  switch (selection.type) {
    case "step":
    case "trigger":
    case "condition": {
      const items =
        selection.type === "step"
          ? definition.steps
          : selection.type === "trigger"
            ? definition.triggers
            : definition.conditions;
      if (!items.length) return { type: "overview" };
      let index = Math.max(0, Math.min(selection.index, items.length - 1));
      // End markers have no editable row. Other section markers (case, catch,
      // choice) do, and must remain selectable in the inspector.
      if (selection.type === "step")
        while (index > 0 && definition.steps[index].type === "end") index--;
      return { ...selection, index };
    }
    case "overview":
    case "settings":
    case "test":
    case "name":
    case "problems":
      return selection;
  }
}
export function sameFlowSelection(a: FlowSelection, b: FlowSelection): boolean {
  return (
    a.type === b.type &&
    (!("index" in a) || ("index" in b && a.index === b.index))
  );
}
export function problemTarget(path: readonly PropertyKey[]): FlowSelection {
  const index = typeof path[1] === "number" ? path[1] : 0;
  switch (path[0]) {
    case "steps":
      return { type: "step", index };
    case "triggers":
      return { type: "trigger", index };
    case "conditions":
      return { type: "condition", index };
    case "queue":
    case "cooldownSeconds":
    case "userCooldownSeconds":
      return { type: "settings" };
    case "name":
      return { type: "name" };
    default:
      return { type: "overview" };
  }
}
// Installed actions retain settings until Studio resolves them for a run.
export const parseEditorAction = Schema.decodeUnknownSync(
  CommunityActionDefinitionSchema,
  { onExcessProperty: "error" },
);
export function flowProblems(
  definition: AutomationDefinition,
): readonly FlowProblem[] {
  try {
    parseEditorAction(definition, { errors: "all" });
    return [];
  } catch (cause) {
    if (!Schema.isSchemaError(cause)) throw cause;
    const formatIssues = (error: Schema.SchemaError) =>
      SchemaIssue.makeFormatterStandardSchemaV1()(error.issue).issues.map(
        (issue) => ({
          message: issue.message,
          path:
            issue.path?.map((part) =>
              typeof part === "object" ? part.key : part,
            ) ?? [],
        }),
      );
    let issues = formatIssues(cause);
    // Legacy reviewed requests may omit their mode. Report only the explicitly
    // selected custom contract, without hiding errors elsewhere in the step.
    definition.steps.forEach((step, index) => {
      if (step.type !== "obs-request" || !isCustomObsRequest(step.request))
        return;
      issues = issues.filter(
        ({ path }) =>
          !(path[0] === "steps" && path[1] === index && path[2] === "request"),
      );
      try {
        Schema.decodeUnknownSync(ObsCustomRequestSchema, { errors: "all" })(
          step.request,
        );
      } catch (error) {
        if (!Schema.isSchemaError(error)) throw error;
        issues.push(
          ...formatIssues(error).map((issue) => ({
            ...issue,
            path: ["steps", index, "request", ...issue.path],
          })),
        );
      }
    });
    // The schema reports each alternative of a union. Only the already
    // selected provider, category mode and prediction status are editable.
    const seen = new Set<string>();
    return issues.flatMap(({ path, message }) => {
      const target = problemTarget(path);
      const location =
        "index" in target
          ? `${target.type === "step" ? "Step" : target.type === "trigger" ? "Trigger" : "Condition"} ${target.index + 1}`
          : target.type === "name"
            ? "Name"
            : target.type === "settings"
              ? "Settings"
              : "Action";
      const step =
        target.type === "step" ? definition.steps[target.index] : undefined;
      const op = step?.type === "platform" ? step.operation : undefined;
      const fieldPath = path.slice("index" in target ? 2 : 0);
      const last = fieldPath.at(-1);
      const keyName = typeof last === "number" ? fieldPath.at(-2) : last;
      const words = String(keyName ?? "configuration")
        .replace(/([a-z])([A-Z])/g, "$1 $2")
        .toLowerCase()
        .replace(/\bid\b/g, "ID");
      const fieldName =
        typeof last === "number" ? `${words} ${last + 1}` : words;
      if (path[2] === "operation" && op) {
        if (
          op.type === "category" &&
          (path[3] === "categoryName" || path[3] === "categoryId")
        ) {
          const byName = "categoryName" in op && op.categoryName !== undefined;
          if (
            path[3] !== (byName ? "categoryName" : "categoryId") ||
            message.includes("never | undefined")
          )
            return [];
          if (message.includes("length of at least 1"))
            message = byName
              ? "Enter the exact category name."
              : "Choose a category or enter its ID.";
        }
        if (
          op.type === "prediction-end" &&
          op.resolution.status === "resolved" &&
          path[4] === "status" &&
          message.includes('"locked"')
        )
          return [];
        if (
          (op.type === "user-group-add" ||
            op.type === "user-group-remove" ||
            op.type === "user-group-contains") &&
          op.provider === "youtube" &&
          ((path[3] === "provider" && message.includes('"twitch"')) ||
            (path[3] === "userLogin" && message === "Missing key"))
        )
          return [];
      }
      const key = JSON.stringify([path, message]);
      if (seen.has(key)) return [];
      seen.add(key);
      if (
        message === "Expected a value with a length of at least 1" ||
        message === "Missing key"
      )
        message = `Enter a value for ${fieldName}.`;
      else if (message === "Expected a UUID")
        message = `Choose a resource for ${fieldName} or enter its UUID.`;
      else if (message.startsWith("Expected ")) {
        const requirement = message.slice(9);
        message = requirement.startsWith('"')
          ? `Choose one of ${requirement.replaceAll(" | ", ", ")}.`
          : `Use ${requirement} for ${fieldName}.`;
      }
      const title =
        step?.type === "platform" &&
        step.operation.type === "title" &&
        step.operation.provider === "twitch" &&
        !step.operation.text.includes("{{")
          ? twitchTitleError(step.operation.text)
          : undefined;
      if (
        title &&
        path[2] === "operation" &&
        (path[3] === "text" || path.length === 3)
      )
        return {
          target,
          path: [
            "steps",
            "index" in target ? target.index : 0,
            "operation",
            "text",
          ],
          message: `${location}: ${title}`,
        };
      const field =
        fieldPath.length && fieldName.toLowerCase() !== location.toLowerCase()
          ? fieldName.charAt(0).toUpperCase() + fieldName.slice(1)
          : "";
      return {
        target,
        path,
        message: `${location}${field ? ` / ${field}` : ""}: ${message}`,
      };
    });
  }
}
const operators = {
  equals: "equals",
  "not-equals": "does not equal",
  contains: "contains",
  greater: "is greater than",
  less: "is less than",
  exists: "exists",
  "not-exists": "does not exist",
  "greater-or-equal": "is at least",
  "less-or-equal": "is at most",
  "starts-with": "starts with",
  "ends-with": "ends with",
} satisfies Record<AutomationCondition["operator"], string>;
export function conditionSummary(
  condition: AutomationCondition,
  connections: ApiOutput<"/api/obs/connections">["connections"] = [],
): string {
  for (const connection of connections) {
    const field = automationObsFields.find(
      (item) =>
        automationObsConditionKey(item.name, connection.id) === condition.field,
    );
    if (field)
      return `OBS · ${connection.name} / ${conditionSummary({ ...condition, field: field.name })}`;
  }
  const preset = automationObsConditions.find(
    (item) =>
      item.condition.field === condition.field &&
      item.condition.operator === condition.operator &&
      item.condition.value === condition.value,
  );
  if (preset) return preset.label;
  return `${automationObsFields.find((field) => field.name === condition.field)?.label ?? (condition.field || "Choose a field")} ${operators[condition.operator]}${["exists", "not-exists"].includes(condition.operator) ? "" : ` ${JSON.stringify(condition.value)}`}`;
}
export function triggerSummary(
  trigger: AutomationDefinition["triggers"][number],
  catalog: ApiOutput<"/api/automations/catalog"> | null,
): string {
  switch (trigger.type) {
    case "cron":
      return `Cron / ${trigger.expression} / ${trigger.timezone}`;
    case "manual":
      return "Manual run / Shortcut or authorized control";
    case "event":
      if (trigger.obsEventName)
        return `Engine protocol / ${trigger.obsEventName}`;
      return (
        catalog?.events.find(
          (e) =>
            e.event === trigger.event &&
            e.source === trigger.source &&
            e.twitchReward?.event === trigger.twitchReward?.event &&
            e.twitchPowerUp?.event === trigger.twitchPowerUp?.event &&
            isTwitchGiftBombPreset(e.twitchNotification) ===
              isTwitchGiftBombPreset(trigger.twitchNotification) &&
            e.twitchHypeTrain?.event === trigger.twitchHypeTrain?.event &&
            Boolean(e.twitchStreamUpdate) ===
              Boolean(trigger.twitchStreamUpdate),
        )?.label ??
        `${trigger.event || "Choose an event"} / ${trigger.source || "Any source"}`
      );
    case "chat": {
      const mode = trigger.mode ?? "command";
      const match = {
        command: trigger.commands.join(", ") || "Choose a command",
        exact: `Message equals ${trigger.commands.join(", ")}`,
        contains: `Message contains ${trigger.commands.join(", ")}`,
        any: "Any message",
        first: "First message",
      } satisfies Record<typeof mode, string>;
      return `${trigger.provider} / ${match[mode]} / ${trigger.permission}`;
    }
    case "timer":
      return `${trigger.once ? "Once after" : "Every"} ${trigger.seconds}${trigger.maxSeconds === undefined ? "" : `–${trigger.maxSeconds}`} seconds${trigger.liveOnly ? " / While streaming" : ""}${trigger.minMessages ? ` / ${trigger.minMessages}+ messages` : ""}`;
    case "obs":
      return `Production / ${trigger.event.replaceAll("-", " ")}${trigger.event === "scene" ? ` / ${trigger.scene || "Any scene"}` : ""}`;
    case "value":
      return `${automationValueTarget(trigger.scope).type} / ${trigger.key || "Any variable"} / ${automationValueTarget(trigger.scope).persistence} / ${trigger.match.type === "crosses" ? `crosses ${trigger.match.direction} ${trigger.match.threshold}` : trigger.match.type}`;
  }
}
export function settingsSummary(definition: AutomationDefinition): string {
  return [
    definition.queuePriority === "high" ? "High priority" : "",
    definition.queue !== "default"
      ? `Queue: ${definition.queue || "Choose a queue"}`
      : "",
    definition.cooldownSeconds ? `${definition.cooldownSeconds}s cooldown` : "",
    definition.userCooldownSeconds
      ? `${definition.userCooldownSeconds}s per viewer`
      : "",
  ]
    .filter(Boolean)
    .join(" / ");
}

/** History and reordering retain unchanged item identities. Follow that item;
 * fall back to the nearest surviving row when it was edited or removed. */
export function reconcileFlowSelection(
  selection: FlowSelection,
  before: AutomationDefinition,
  after: AutomationDefinition,
): FlowSelection {
  if (!("index" in selection)) return selection;
  const previous =
    selection.type === "step"
      ? before.steps
      : selection.type === "trigger"
        ? before.triggers
        : before.conditions;
  const next: readonly unknown[] =
    selection.type === "step"
      ? after.steps
      : selection.type === "trigger"
        ? after.triggers
        : after.conditions;
  const index = next.indexOf(previous[selection.index]);
  return normalizeFlowSelection(
    index < 0 ? selection : { ...selection, index },
    after,
  );
}
