import {
  AutomationStepRecoverySchema,
  type AutomationStep,
} from "@stream3/contracts";
import * as Schema from "effect/Schema";
import { automationStepGroups } from "./authoring";

const format = "stream3.automation-steps";
const maxBytes = 256 * 1024;

export function copyAutomationSteps(
  steps: readonly AutomationStep[],
  index: number,
): string {
  const group = automationStepGroups(steps).find(
    (item) => item.start === index,
  );
  if (!group) throw new Error("Select a step or a complete block to copy.");
  const text = JSON.stringify({
    format,
    version: 1,
    steps: steps.slice(group.start, group.end),
  });
  if (new TextEncoder().encode(text).length > maxBytes)
    throw new Error("These steps are too large to copy.");
  return text;
}

export function pasteAutomationSteps(
  steps: readonly AutomationStep[],
  index: number,
  text: string,
): { steps: AutomationStep[]; index: number } {
  if (new TextEncoder().encode(text).length > maxBytes)
    throw new Error("The copied steps are too large.");
  const value: unknown = JSON.parse(text);
  if (
    !value ||
    typeof value !== "object" ||
    !("format" in value) ||
    value.format !== format ||
    !("version" in value) ||
    value.version !== 1 ||
    !("steps" in value) ||
    !Array.isArray(value.steps) ||
    !value.steps.length
  ) {
    throw new Error("Copy a step or block from an automation first.");
  }
  if (steps.length + value.steps.length > 64)
    throw new Error("An action can contain up to 64 steps.");
  const copied = Schema.decodeUnknownSync(
    Schema.Array(AutomationStepRecoverySchema),
  )(value.steps);
  if (!automationStepGroups(copied).length)
    throw new Error("Copied steps must contain complete blocks.");
  if (steps.length + copied.length > 64)
    throw new Error("An action can contain up to 64 steps.");
  const group = automationStepGroups(steps).find(
    (item) => item.start === index,
  );
  if (!group) throw new Error("Select a step or block to paste after.");
  const next = [
    ...steps.slice(0, group.end),
    ...copied.map(({ stepId: _id, ...step }) => step),
    ...steps.slice(group.end),
  ];
  if (!automationStepGroups(next).length)
    throw new Error("The copied steps do not fit here.");
  return { steps: next, index: group.end };
}
