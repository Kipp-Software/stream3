import {
  automationResultFields,
  isAutomationBlockType as isAutomationBlock,
  isAutomationMarkerType as isAutomationMarker,
  type AutomationStep,
  type AutomationSaved,
} from "@stream3/contracts";

export {
  isAutomationBlockType as isAutomationBlock,
  isAutomationMarkerType as isAutomationMarker,
} from "@stream3/contracts";

/** Wrap an existing instruction, preserving it and its metadata. */
export function replaceAutomationStep(
  steps: readonly AutomationStep[],
  index: number,
  replacement: AutomationStep,
): AutomationStep[] | null {
  if (!steps[index] || isAutomationBlock(steps[index].type)) return null;
  const wrapped: AutomationStep[] = isAutomationBlock(replacement.type)
    ? [
        replacement,
        ...(replacement.type === "switch"
          ? [{ type: "case", value: "" } as const]
          : replacement.type === "random"
            ? [{ type: "choice", weight: 1 } as const]
            : []),
        steps[index],
        ...(replacement.type === "try"
          ? [{ type: "catch", outcome: "failure" } as const]
          : []),
        { type: "end" },
      ]
    : [replacement];
  const next = [...steps];
  next.splice(index, 1, ...wrapped);
  return next.length <= 64 && automationStepTree(next) ? next : null;
}
/** Insert complete blocks atomically, including an optional new Else branch. */
export function insertAutomationStep(
  steps: readonly AutomationStep[],
  index: number,
  step: AutomationStep,
  addElse = false,
): { steps: AutomationStep[]; index: number } | null {
  if (
    !Number.isInteger(index) ||
    index < 0 ||
    index > steps.length ||
    isAutomationMarker(step.type)
  )
    return null;
  const body: AutomationStep[] = [step];
  if (step.type === "switch") body.push({ type: "case", value: "" });
  if (step.type === "random") body.push({ type: "choice", weight: 1 });
  if (step.type === "try") body.push({ type: "catch", outcome: "failure" });
  if (isAutomationBlock(step.type)) body.push({ type: "end" });
  const next = [...steps];
  next.splice(
    index,
    0,
    ...(addElse ? [{ type: "else" } as const] : []),
    ...body,
  );
  if (next.length > 64 || !automationStepTree(next)) return null;
  let depth = 0;
  for (const item of next) {
    if (isAutomationBlock(item.type) && ++depth > 8) return null;
    if (item.type === "end") depth--;
  }
  return { steps: next, index: index + (addElse ? 1 : 0) };
}
/** Suggestions are references, not promises that a skipped branch produced a result. */
export function automationFieldSuggestions(
  steps: readonly AutomationStep[],
  before: number,
  definitions: readonly AutomationSaved[] = [],
): string[] {
  const fields = new Set<string>();
  for (const step of steps.slice(0, before)) {
    if (
      (step.type === "repeat" ||
        step.type === "while" ||
        step.type === "foreach") &&
      step.iteration
    )
      fields.add(`local.${step.iteration}`);
    if (step.type === "catch") {
      fields.add("failure.outcome");
      fields.add("failure.message");
    }
    if (step.type === "foreach") fields.add(`local.${step.item}`);
    if (step.type === "calculate") fields.add(`local.${step.key}`);
    if (step.type === "value") fields.add(`${step.scope}.${step.key}`);
    if (!("output" in step) || !step.output) continue;
    // Capturing an alias replaces the complete previous response, not a union.
    for (const field of fields)
      if (field.startsWith(`result.${step.output}.`)) fields.delete(field);
    const keys = automationResultFields(step, definitions);
    for (const key of keys) fields.add(`result.${step.output}.${key}`);
  }
  return [...fields];
}

/** Reorder sibling instructions; an If owns its complete Then/Else block. */
export function automationStepGroups(steps: readonly AutomationStep[]) {
  const groups: { start: number; end: number; parent: string }[] = [];
  const stack: {
    start: number;
    type: AutomationStep["type"];
    branch: string;
    fallback: boolean;
    caught: Set<string>;
  }[] = [];
  const parent = () => stack.map((s) => `${s.start}:${s.branch}`).join("/");
  for (const [index, step] of steps.entries()) {
    if (step.type === "end") {
      const open = stack.pop();
      if (!open) return [];
      groups.find((g) => g.start === open.start)!.end = index + 1;
    } else if (isAutomationMarker(step.type)) {
      const open = stack.at(-1);
      if (!open) return [];
      if (step.type === "else" && open.type === "if" && !open.fallback) {
        open.branch = "else";
        open.fallback = true;
      } else if (
        step.type === "case" &&
        open.type === "switch" &&
        !open.fallback
      )
        open.branch = String(index);
      else if (
        step.type === "default" &&
        open.type === "switch" &&
        !open.fallback
      ) {
        open.branch = String(index);
        open.fallback = true;
      } else if (step.type === "choice" && open.type === "random")
        open.branch = String(index);
      else if (
        step.type === "catch" &&
        open.type === "try" &&
        !open.caught.has(step.outcome)
      ) {
        open.caught.add(step.outcome);
        open.branch = String(index);
      } else return [];
    } else {
      const open = stack.at(-1);
      if (
        open &&
        (open.type === "switch" || open.type === "random") &&
        open.branch === "then"
      )
        return [];
      groups.push({ start: index, end: index + 1, parent: parent() });
      if (isAutomationBlock(step.type))
        stack.push({
          start: index,
          type: step.type,
          branch: "then",
          fallback: false,
          caught: new Set(),
        });
    }
  }
  return stack.length ? [] : groups;
}
export function reorderAutomationStep(
  steps: readonly AutomationStep[],
  from: number,
  target: number,
  edge: "before" | "after",
): { steps: AutomationStep[]; index: number } | null {
  const groups = automationStepGroups(steps);
  const source = groups.find((g) => g.start === from);
  const destination = groups.find((g) => g.start === target);
  if (
    !source ||
    !destination ||
    source === destination ||
    source.parent !== destination.parent
  )
    return null;
  const boundary = edge === "before" ? destination.start : destination.end;
  const count = source.end - source.start;
  const index = boundary > source.start ? boundary - count : boundary;
  if (index === source.start) return null;
  const next = [...steps];
  const moved = next.splice(source.start, count);
  next.splice(index, 0, ...moved);
  return { steps: next, index };
}

export type AutomationBlockSection = {
  marker: number | null;
  label: string;
  start: number;
  end: number;
  children: AutomationTreeNode[];
};
export type AutomationTreeNode =
  | {
      type: "block";
      index: number;
      end: number;
      sections: AutomationBlockSection[];
    }
  | { type: "step"; index: number }
  | {
      type: "branch";
      index: number;
      end: number;
      otherwise: number | null;
      thenSteps: AutomationTreeNode[];
      elseSteps: AutomationTreeNode[];
    };

/** Presentation only: persisted plans retain their existing flat control-flow contract. */
export function automationStepTree(
  steps: readonly AutomationStep[],
): AutomationTreeNode[] | null {
  const groups = automationStepGroups(steps);
  if (steps.length && !groups.length) return null;
  const read = (start: number, end: number): AutomationTreeNode[] => {
    const nodes: AutomationTreeNode[] = [];
    for (let index = start; index < end;) {
      if (!isAutomationBlock(steps[index].type)) {
        nodes.push({ type: "step", index });
        index++;
        continue;
      }
      const group = groups.find((g) => g.start === index)!;
      if (steps[index].type !== "if") {
        const sections: AutomationBlockSection[] = [];
        if (
          steps[index].type === "repeat" ||
          steps[index].type === "while" ||
          steps[index].type === "foreach"
        )
          sections.push({
            marker: null,
            label: "Loop body",
            start: index + 1,
            end: group.end - 1,
            children: read(index + 1, group.end - 1),
          });
        else {
          const markers: number[] = [];
          for (let child = index + 1; child < group.end - 1;) {
            if (isAutomationMarker(steps[child].type)) markers.push(child);
            child = groups.find((g) => g.start === child)?.end ?? child + 1;
          }
          if (steps[index].type === "try") {
            const end = markers[0] ?? group.end - 1;
            sections.push({
              marker: null,
              label: "Try",
              start: index + 1,
              end,
              children: read(index + 1, end),
            });
          }
          markers.forEach((marker, at) => {
            const step = steps[marker];
            const end = markers[at + 1] ?? group.end - 1;
            const label =
              step.type === "case"
                ? `Case ${JSON.stringify(step.value)}`
                : step.type === "choice"
                  ? `Weight ${step.weight}`
                  : step.type === "catch"
                    ? step.outcome === "failure"
                      ? "On failure"
                      : "On unknown outcome"
                    : "Default";
            sections.push({
              marker,
              label,
              start: marker + 1,
              end,
              children: read(marker + 1, end),
            });
          });
        }
        nodes.push({ type: "block", index, end: group.end, sections });
        index = group.end;
        continue;
      }
      let otherwise: number | null = null;
      for (let child = index + 1; child < group.end - 1;) {
        if (steps[child].type === "else") {
          otherwise = child;
          break;
        }
        child = groups.find((g) => g.start === child)?.end ?? child + 1;
      }
      nodes.push({
        type: "branch",
        index,
        end: group.end,
        otherwise,
        thenSteps: read(index + 1, otherwise ?? group.end - 1),
        elseSteps: otherwise === null ? [] : read(otherwise + 1, group.end - 1),
      });
      index = group.end;
    }
    return nodes;
  };
  return read(0, steps.length);
}
export type AutomationDrop =
  | { type: "before" | "after"; index: number }
  | { type: "branch"; index: number; branch: "then" | "else" }
  | { type: "section"; index: number; section: number }
  | { type: "root" };

export function moveAutomationStep(
  steps: readonly AutomationStep[],
  from: number,
  drop: AutomationDrop,
): { steps: AutomationStep[]; index: number } | null {
  const groups = automationStepGroups(steps);
  const source = groups.find((g) => g.start === from);
  if (!source) return null;
  const tree = automationStepTree(steps);
  if (!tree) return null;
  const branches = (
    nodes: AutomationTreeNode[],
  ): Extract<AutomationTreeNode, { type: "branch" }>[] =>
    nodes.flatMap((n) =>
      n.type === "branch"
        ? [n, ...branches(n.thenSteps), ...branches(n.elseSteps)]
        : n.type === "block"
          ? n.sections.flatMap((s) => branches(s.children))
          : [],
    );
  let boundary = steps.length;
  let addElse = false;
  if (drop.type === "section") {
    const find = (
      nodes: AutomationTreeNode[],
    ): Extract<AutomationTreeNode, { type: "block" }> | undefined => {
      for (const node of nodes) {
        if (node.type === "block" && node.index === drop.index) return node;
        const found =
          node.type === "block"
            ? find(node.sections.flatMap((s) => s.children))
            : node.type === "branch"
              ? find([...node.thenSteps, ...node.elseSteps])
              : undefined;
        if (found) return found;
      }
    };
    const node = find(tree);
    if (
      !node ||
      !node.sections[drop.section] ||
      (node.index >= source.start && node.index < source.end)
    )
      return null;
    boundary = node.sections[drop.section].end;
  } else if (drop.type === "branch") {
    const node = branches(tree).find((n) => n.index === drop.index);
    if (!node || (node.index >= source.start && node.index < source.end))
      return null;
    boundary =
      drop.branch === "then" ? (node.otherwise ?? node.end - 1) : node.end - 1;
    addElse = drop.branch === "else" && node.otherwise === null;
  } else if (drop.type !== "root") {
    const target = groups.find((g) => g.start === drop.index);
    if (!target || (target.start >= source.start && target.start < source.end))
      return null;
    boundary = drop.type === "before" ? target.start : target.end;
  }
  if (boundary > source.start && boundary < source.end) return null;
  const next = [...steps];
  const moved = next.splice(source.start, source.end - source.start);
  const index = boundary > source.start ? boundary - moved.length : boundary;
  if (addElse) next.splice(index, 0, { type: "else" });
  next.splice(index + (addElse ? 1 : 0), 0, ...moved);
  if (
    next.length > 64 ||
    !automationStepTree(next) ||
    next.every((s, i) => s === steps[i])
  )
    return null;
  // Match the execution compiler's nesting bound before accepting a move.
  let depth = 0;
  for (const step of next) {
    if (isAutomationBlock(step.type) && ++depth > 8) return null;
    if (step.type === "end") depth--;
  }
  return { steps: next, index: index + (addElse ? 1 : 0) };
}

/** A section marker owns its children; deleting one cannot merge branches accidentally. */
export function removeAutomationStep(
  steps: readonly AutomationStep[],
  index: number,
): AutomationStep[] | null {
  const tree = automationStepTree(steps);
  if (!tree) return null;
  const sectionEnd = (nodes: AutomationTreeNode[]): number | undefined => {
    for (const node of nodes) {
      if (node.type === "block") {
        const own = node.sections.find((section) => section.marker === index);
        if (own)
          return node.sections.filter((section) => section.marker !== null)
            .length > 1
            ? own.end
            : undefined;
        const child = sectionEnd(
          node.sections.flatMap((section) => section.children),
        );
        if (child !== undefined) return child;
      } else if (node.type === "branch") {
        const child = sectionEnd([...node.thenSteps, ...node.elseSteps]);
        if (child !== undefined) return child;
      }
    }
  };
  const end = isAutomationMarker(steps[index]?.type)
    ? sectionEnd(tree)
    : automationStepGroups(steps).find((group) => group.start === index)?.end;
  if (end === undefined) return null;
  return [...steps.slice(0, index), ...steps.slice(end)];
}
