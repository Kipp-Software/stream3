import {
  newAutomation,
  isAutomationBlockType,
  isAutomationLoopType,
  type AutomationDefinition,
  type AutomationStep,
} from "@stream3/contracts";
import { automationStepGroups } from "./authoring";

export function organizeActions<
  T extends { definition: AutomationDefinition; displayName?: string },
>(
  items: readonly T[],
  query: string,
  favoritesOnly: boolean,
): { name: string; items: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const d = item.definition;
    if (favoritesOnly && !d.favorite) continue;
    if (
      !`${item.displayName ?? d.name} ${d.group ?? ""} ${d.queue} ${d.triggers.map((t) => t.type).join(" ")}`
        .toLowerCase()
        .includes(query.toLowerCase())
    )
      continue;
    const name = d.group?.trim() || "Ungrouped";
    groups.set(name, [...(groups.get(name) ?? []), item]);
  }
  return [...groups]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, values]) => ({
      name,
      items: values.toSorted(
        (a, b) =>
          Number(!!b.definition.favorite) - Number(!!a.definition.favorite) ||
          (a.displayName ?? a.definition.name).localeCompare(
            b.displayName ?? b.definition.name,
          ),
      ),
    }));
}
export function duplicateAction(
  definition: AutomationDefinition,
  id: string,
): AutomationDefinition {
  return {
    ...structuredClone(definition),
    id,
    name: `${definition.name.slice(0, 93)} (copy)`,
    favorite: false,
  };
}

export type ExtractActionResult =
  | { type: "ready"; parent: AutomationDefinition; child: AutomationDefinition }
  | { type: "unavailable"; reason: string };
/** Extraction must not change scope semantics: scoped state requires an explicit call interface. */
export function extractActionBlock(
  definition: AutomationDefinition,
  index: number,
  id: string,
): ExtractActionResult {
  const group = automationStepGroups(definition.steps).find(
    (g) => g.start === index,
  );
  if (!group)
    return { type: "unavailable", reason: "Select a complete step or block." };
  // Legacy skips count authored positions; extraction changes those positions in both actions.
  if (definition.steps.some((step) => step.type === "condition" && !!step.skip))
    return {
      type: "unavailable",
      reason: "Convert skip conditions to If blocks before extracting steps.",
    };
  const steps = definition.steps.slice(index, group.end);
  const scoped = steps.some(
    (step) =>
      step.type === "calculate" ||
      step.type === "foreach" ||
      ((step.type === "repeat" || step.type === "while") && !!step.iteration) ||
      (step.type === "value" && step.scope === "local") ||
      ("output" in step && !!step.output) ||
      /(?:local|arg|result)\./.test(JSON.stringify(step)),
  );
  if (scoped)
    return {
      type: "unavailable",
      reason:
        "This block uses scoped values. Create a reusable action with explicit arguments and results to preserve their meaning.",
    };
  let loops = 0;
  const stack: boolean[] = [];
  for (const step of steps) {
    if (step.type === "break" || step.type === "continue") {
      if (!loops)
        return {
          type: "unavailable",
          reason: "This block controls a loop outside the selection.",
        };
    }
    if (isAutomationBlockType(step.type)) {
      const loop = isAutomationLoopType(step.type);
      stack.push(loop);
      if (loop) loops++;
    }
    if (step.type === "end" && stack.pop()) loops--;
  }
  const child = {
    ...newAutomation(id),
    name: `${definition.name.slice(0, 88)} — extracted`,
    ...(definition.group ? { group: definition.group } : {}),
    steps: structuredClone(steps),
  };
  const call: AutomationStep = { type: "call", automationId: id };
  return {
    type: "ready",
    child,
    parent: {
      ...definition,
      steps: [
        ...definition.steps.slice(0, index),
        call,
        ...definition.steps.slice(group.end),
      ],
    },
  };
}
