import { compileScript } from "./script-compiler.ts";
import { acceptsTriggerInput } from "./trigger-index.ts";
import {
  isAutomationBlockStep,
  isAutomationLoopStep,
  isAutomationBlockType,
  isAutomationMarkerType,
  unreachable,
} from "@stream3/contracts";
import type {
  AutomationDefinition,
  AutomationPlanStep,
  AutomationStep,
  AutomationBlockStep,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";

type Located = { step: AutomationStep; index: number };
type Block = AutomationBlockStep;
type Branch = { marker?: Located; body: Node[] };
type Node =
  | { type: "leaf"; entry: Located }
  | {
      type: "block";
      entry: Located & { step: Block };
      branches: Branch[];
      end: number;
    };
const error = (message: string): never => {
  throw new RequestError(message);
};

/** Parse all structure before applying enabled flags so disabling never hides malformed blocks. */
function parseBlocks(steps: readonly AutomationStep[]): Node[] {
  let index = 0;
  const sequence = (
    depth: number,
    loopKeys: readonly (string | undefined)[] = [],
  ): Node[] => {
    const nodes: Node[] = [];
    while (index < steps.length && !isAutomationMarkerType(steps[index].type)) {
      const step = steps[index],
        start = index++;
      if (!isAutomationBlockStep(step)) {
        if (
          (step.type === "break" || step.type === "continue") &&
          !loopKeys.length
        )
          error(`${step.type} requires an enclosing repeat or while`);
        nodes.push({ type: "leaf", entry: { step, index: start } });
        continue;
      }
      if (depth >= 8) error("Use at most 8 nested condition blocks");
      if (
        step.type === "repeat" &&
        (!Number.isInteger(step.count) || step.count < 1 || step.count > 100)
      )
        error("Repeat count must be between 1 and 100");
      if (
        step.type === "while" &&
        (!Number.isInteger(step.maxIterations) ||
          step.maxIterations < 1 ||
          step.maxIterations > 100)
      )
        error("While limit must be between 1 and 100");
      if (
        step.type === "foreach" &&
        (!Number.isInteger(step.maxItems) ||
          step.maxItems < 1 ||
          step.maxItems > 100)
      )
        error("For each limit must be between 1 and 100");
      const isLoop = isAutomationLoopStep(step);
      if (isLoop && step.iteration && loopKeys.includes(step.iteration))
        error("Nested loops must use different iteration variable names");
      if (
        step.type === "foreach" &&
        (step.item === step.iteration || loopKeys.includes(step.item))
      )
        error("Nested loop bindings must use distinct variable names");
      const nestedKeys = isLoop
        ? [
            ...loopKeys,
            step.iteration,
            ...(step.type === "foreach" ? [step.item] : []),
          ]
        : loopKeys;
      const branches: Branch[] = [{ body: sequence(depth + 1, nestedKeys) }];
      const values = new Set<string>();
      while (index < steps.length && steps[index].type !== "end") {
        const marker = steps[index++];
        if (marker.enabled === false)
          error(
            "Branch markers cannot be disabled; disable their containing block",
          );
        switch (step.type) {
          case "if":
            if (marker.type !== "else" || branches.length > 1)
              error("Else requires an unmatched if");
            break;
          case "foreach":
          case "while":
          case "repeat":
            error("Loops only accept steps followed by end");
            break;
          case "switch": {
            if (marker.type !== "case" && marker.type !== "default")
              error("Switch accepts case or default branches");
            if (
              branches.some((branch) => branch.marker?.step.type === "default")
            )
              error("Default must be the last switch branch");
            if (marker.type === "case") {
              const key = JSON.stringify(marker.value);
              if (values.has(key)) error("Switch case values must be unique");
              values.add(key);
            }
            break;
          }
          case "try":
            if (marker.type !== "catch")
              error("Try accepts typed catch branches");
            if (
              marker.type === "catch" &&
              branches.some(
                (branch) =>
                  branch.marker?.step.type === "catch" &&
                  branch.marker.step.outcome === marker.outcome,
              )
            )
              error("Each failure outcome can be caught once");
            break;
          case "random":
            if (marker.type !== "choice")
              error("Random accepts weighted choice branches");
            if (
              marker.type === "choice" &&
              (!Number.isInteger(marker.weight) ||
                marker.weight < 1 ||
                marker.weight > 1000)
            )
              error("Choice weight must be between 1 and 1,000");
            break;
          default:
            unreachable(step);
        }
        branches.push({
          marker: { step: marker, index: index - 1 },
          body: sequence(depth + 1, nestedKeys),
        });
      }
      if (index >= steps.length) error(`Every ${step.type} requires an end`);
      if (steps[index].enabled === false)
        error("End markers cannot be disabled; disable their containing block");
      if (step.type === "switch" || step.type === "random") {
        if (branches[0].body.length)
          error(`${step.type} needs a branch before its steps`);
        branches.shift();
        if (!branches.length) error(`${step.type} needs at least one branch`);
      }
      if (step.type === "try" && branches.length < 2)
        error("Try needs at least one catch branch");
      nodes.push({
        type: "block",
        entry: { step, index: start },
        branches,
        end: index++,
      });
    }
    return nodes;
  };
  const result = sequence(0);
  if (index < steps.length) error("Branch or end requires a matching block");
  return result;
}

/** Package builds and deployment validate the same call graph, including queued children. */
export function validateAutomationCalls(
  definition: AutomationDefinition,
  definitions: ReadonlyMap<string, AutomationDefinition>,
) {
  const depths = new Map<string, number>(),
    branchWidths = new Map<string, number>(),
    visiting = new Set<string>();
  const validateCalls = (def: AutomationDefinition): number => {
    if (visiting.has(def.id) || visiting.size >= 8)
      return error("Action calls cannot have cycles or more than 8 levels");
    const known = depths.get(def.id);
    if (known !== undefined) return known;
    if (
      def !== definition &&
      def.steps.some((s) => s.type === "script" && s.typedTrigger)
    )
      for (const input of definition.triggers)
        if (
          !def.triggers.some((trigger) => acceptsTriggerInput(trigger, input))
        )
          return error(
            `${definition.name} cannot call ${def.name} with its ${input.type} trigger. Use a compatible trigger or a workflow with explicit arguments.`,
          );
    visiting.add(def.id);
    let depth = 1;
    let width = 1;
    for (const step of def.steps)
      if (step.type === "call" || step.type === "enqueue") {
        const child = definitions.get(step.automationId);
        if (!child)
          return error(`Missing reusable action: ${step.automationId}`);
        if (
          step.type === "enqueue" &&
          step.completion.type === "wait" &&
          step.completion.guard
        ) {
          const field = step.completion.guard.field;
          if (
            !child.steps.some(
              (s) =>
                s.type === "script" ||
                (((s.type === "value" && s.scope === "local") ||
                  s.type === "calculate") &&
                  s.key === field),
            )
          )
            return error(
              `Queued guard ${child.name} does not declare local.${field}`,
            );
        }
        depth = Math.max(depth, 1 + validateCalls(child));
        const count =
          step.type === "enqueue" && step.completion.type === "wait"
            ? (step.completion.parallel?.values.length ?? 1)
            : 1;
        width = Math.max(width, count * branchWidths.get(child.id)!);
      }
    visiting.delete(def.id);
    if (depth > 8)
      return error("Action calls cannot have cycles or more than 8 levels");
    depths.set(def.id, depth);
    if (width > 16) return error("Use at most 16 nested parallel branches");
    branchWidths.set(def.id, width);
    return depth;
  };
  validateCalls(definition);
}

/** Compile author blocks/calls once. Repeats expand within the same global instruction/time budgets.
 * The pinned plan contains only forward jumps: resume requires no hidden loop/branch state. */
export function automationPlanEntries(
  definition: AutomationDefinition,
  definitions: ReadonlyMap<string, AutomationDefinition>,
): {
  step: AutomationPlanStep;
  source: {
    automationId: string;
    name: string;
    stepIndex: number;
    stepId?: string;
  };
}[] {
  validateAutomationCalls(definition, definitions);
  const plan: {
    step: AutomationPlanStep;
    source: {
      automationId: string;
      name: string;
      stepIndex: number;
      stepId?: string;
    };
  }[] = [];
  let compilationWork = 0;
  const compile = (def: AutomationDefinition, path: string[]) => {
    if (path.includes(def.id) || path.length >= 8)
      error("Reusable actions cannot have cycles or more than 8 levels");
    const emit = (step: AutomationPlanStep, index: number) => {
      if (plan.length >= 256) error("Use at most 256 expanded instructions");
      plan.push({
        step,
        source: {
          automationId: def.id,
          name: def.name,
          stepIndex: index,
          ...(def.steps[index]?.stepId
            ? { stepId: def.steps[index].stepId }
            : {}),
        },
      });
      return plan.length - 1;
    };
    const patchJump = (index: number, target: number) => {
      const step = plan[index].step;
      if (step.type === "jump") plan[index].step = { ...step, target };
    };
    type Loop = { breaks: number[]; continues: number[] };
    const compileSequence = (nodes: Node[], loops: Loop[] = []) => {
      compilationWork += nodes.length + 1;
      if (compilationWork > 4096)
        error(
          "Expanded block traversal exceeds 4,096 entries; reduce nested repeats",
        );
      const offsets = new Map<number, number>();
      const skips: { index: number; target: number }[] = [];
      for (const node of nodes) {
        const { step, index } = node.entry;
        offsets.set(index, plan.length);
        if (step.enabled === false) continue;
        if (node.type === "leaf") {
          if (step.type === "break" || step.type === "continue") {
            const loop = loops.at(-1);
            if (!loop)
              return error(
                `${step.type} requires an enclosing repeat or while`,
              );
            const jump = emit(
              { type: "jump", target: 0, reason: step.type },
              index,
            );
            if (step.type === "break") loop.breaks.push(jump);
            else loop.continues.push(jump);
          } else if (step.type === "call") {
            const child = definitions.get(step.automationId);
            if (!child)
              return error(`Missing reusable action: ${step.automationId}`);
            emit(
              {
                type: "scope-enter",
                arguments: step.arguments ?? {},
                ...(child.argumentSchema && {
                  argumentSchema: child.argumentSchema,
                }),
              },
              index,
            );
            compile(child, [...path, def.id]);
            emit(
              {
                type: "scope-exit",
                ...(step.output ? { output: step.output } : {}),
              },
              index,
            );
          } else if (step.type === "condition" && step.skip) {
            const target = index + step.skip + 1;
            if (target > def.steps.length)
              error("Condition skip exceeds the remaining steps");
            if (
              def.steps
                .slice(index + 1, target)
                .some(
                  (entry) =>
                    isAutomationBlockType(entry.type) ||
                    isAutomationMarkerType(entry.type),
                )
            )
              error("Legacy condition skips cannot cross structured blocks");
            skips.push({
              index: emit(
                { type: "jump", condition: step.condition, target: 0 },
                index,
              ),
              target,
            });
          } else {
            // The pinned source owns identity. Dispatch receives only instruction data.
            const { stepId: _id, ...instruction } = step;
            emit(instruction, index);
          }
          continue;
        }
        const opener = node.entry.step;
        switch (opener.type) {
          case "try": {
            const guard = emit({ type: "try-enter", end: 0 }, index);
            compileSequence(node.branches[0].body, loops);
            emit({ type: "try-exit" }, index);
            const jumps = [emit({ type: "jump", target: 0 }, index)];
            let failureTarget: number | undefined,
              unknownTarget: number | undefined;
            for (const branch of node.branches.slice(1)) {
              if (branch.marker?.step.type !== "catch")
                return error("Try accepts typed catch branches");
              if (branch.marker.step.outcome === "failure")
                failureTarget = plan.length;
              else unknownTarget = plan.length;
              compileSequence(branch.body, loops);
              jumps.push(
                emit({ type: "jump", target: 0 }, branch.marker.index),
              );
            }
            if (failureTarget === undefined && unknownTarget === undefined)
              error("Try needs at least one catch branch");
            for (const jump of jumps) patchJump(jump, plan.length);
            plan[guard].step = {
              type: "try-enter",
              end: plan.length,
              ...(failureTarget === undefined ? {} : { failureTarget }),
              ...(unknownTarget === undefined ? {} : { unknownTarget }),
            };
            break;
          }
          case "foreach": {
            const id = `collection_${plan.length}`;
            const enter = emit(
              {
                type: "foreach-enter",
                id,
                collection: opener.collection,
                maxItems: opener.maxItems,
                end: 0,
              },
              index,
            );
            const breaks: number[] = [],
              items: number[] = [];
            for (let iteration = 0; iteration < opener.maxItems; iteration++) {
              items.push(
                emit(
                  {
                    type: "foreach-item",
                    id,
                    index: iteration,
                    item: opener.item,
                    ...(opener.iteration
                      ? { iteration: opener.iteration }
                      : {}),
                    target: 0,
                  },
                  index,
                ),
              );
              const loop: Loop = { breaks, continues: [] };
              compileSequence(node.branches[0].body, [...loops, loop]);
              for (const jump of loop.continues) patchJump(jump, plan.length);
            }
            const end = plan.length;
            plan[enter].step = {
              type: "foreach-enter",
              id,
              collection: opener.collection,
              maxItems: opener.maxItems,
              end,
            };
            for (const item of items) {
              const step = plan[item].step;
              if (step.type === "foreach-item")
                plan[item].step = { ...step, target: end };
            }
            for (const jump of breaks) patchJump(jump, end);
            emit({ type: "foreach-exit", id }, index);
            break;
          }
          case "while":
          case "repeat": {
            const breaks: number[] = [],
              exits: number[] = [];
            const count =
              opener.type === "repeat" ? opener.count : opener.maxIterations;
            for (let iteration = 0; iteration < count; iteration++) {
              if (opener.type === "while")
                exits.push(
                  emit(
                    {
                      type: "jump",
                      condition: opener.condition,
                      target: 0,
                      reason: "while",
                    },
                    index,
                  ),
                );
              if (opener.iteration)
                emit(
                  {
                    type: "value",
                    scope: "local",
                    key: opener.iteration,
                    operation: "set",
                    value: iteration + 1,
                  },
                  index,
                );
              const loop: Loop = { breaks, continues: [] };
              compileSequence(node.branches[0].body, [...loops, loop]);
              for (const jump of loop.continues) patchJump(jump, plan.length);
            }
            if (opener.type === "while")
              emit(
                {
                  type: "while-limit",
                  condition: opener.condition,
                  maxIterations: opener.maxIterations,
                },
                index,
              );
            for (const jump of [...breaks, ...exits])
              patchJump(jump, plan.length);
            break;
          }
          case "if": {
            const conditional = emit(
              { type: "jump", condition: opener.condition, target: 0 },
              index,
            );
            compileSequence(node.branches[0].body, loops);
            if (node.branches[1]) {
              const skip = emit(
                { type: "jump", target: 0 },
                node.branches[1].marker!.index,
              );
              patchJump(conditional, plan.length);
              compileSequence(node.branches[1].body, loops);
              patchJump(skip, plan.length);
            } else patchJump(conditional, plan.length);
            break;
          }
          case "switch":
          case "random": {
            const dispatch = emit(
              opener.type === "switch"
                ? {
                    type: "switch-jump",
                    field: opener.field,
                    cases: [],
                    fallback: 0,
                  }
                : { type: "random-jump", choices: [] },
              index,
            );
            const cases: {
              value: string | number | boolean | null;
              target: number;
            }[] = [];
            const choices: { weight: number; target: number }[] = [];
            let fallback: number | undefined;
            const jumps: number[] = [];
            for (const branch of node.branches) {
              const marker = branch.marker!;
              if (marker.step.type === "case")
                cases.push({ value: marker.step.value, target: plan.length });
              if (marker.step.type === "default") fallback = plan.length;
              if (marker.step.type === "choice")
                choices.push({
                  weight: marker.step.weight,
                  target: plan.length,
                });
              compileSequence(branch.body, loops);
              jumps.push(emit({ type: "jump", target: 0 }, marker.index));
            }
            for (const jump of jumps) patchJump(jump, plan.length);
            plan[dispatch].step =
              opener.type === "switch"
                ? {
                    type: "switch-jump",
                    field: opener.field,
                    cases,
                    fallback: fallback ?? plan.length,
                  }
                : { type: "random-jump", choices };
            break;
          }
          default:
            unreachable(opener);
        }
      }
      const last = nodes.at(-1);
      const end = last
        ? (last.type === "block" ? last.end : last.entry.index) + 1
        : -1;
      offsets.set(end, plan.length);
      for (const skip of skips) {
        const target = offsets.get(skip.target);
        if (target === undefined)
          error("Legacy condition skips cannot cross structured blocks");
        patchJump(skip.index, target!);
      }
    };
    compileSequence(parseBlocks(def.steps));
  };
  compile(definition, []);
  if (
    plan.reduce(
      (ms, { step }) =>
        ms +
        (step.type === "delay"
          ? step.milliseconds
          : step.type === "enqueue" && step.completion.type === "wait"
            ? step.completion.timeoutMs
            : step.type === "signal" && step.operation.type === "wait"
              ? step.operation.timeoutMs
              : 0),
      0,
    ) > 900000
  )
    error("Use at most 15 minutes of delays and completion waits");
  for (const entry of plan)
    if (entry.step.type === "script")
      entry.step = {
        ...entry.step,
        artifact: compileScript(entry.step.source),
      };
  if (new TextEncoder().encode(JSON.stringify(plan)).byteLength > 262144)
    error(
      "Expanded plan exceeds 256 KiB; shorten request bodies or split the action",
    );
  return plan;
}
export function automationPlan(
  definition: AutomationDefinition,
  definitions: ReadonlyMap<string, AutomationDefinition>,
): AutomationPlanStep[] {
  return automationPlanEntries(definition, definitions).map(
    (entry) => entry.step,
  );
}
