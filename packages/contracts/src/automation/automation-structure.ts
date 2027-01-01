import type { AutomationStep } from "./automation";

import { automationStepStructure } from "./automation";
export { automationStepStructure } from "./automation";
type Role =
  (typeof automationStepStructure)[keyof typeof automationStepStructure];
type TypeByRole<R extends Role> = {
  [
    K in keyof typeof automationStepStructure
  ]: (typeof automationStepStructure)[K] extends R ? K : never;
}[keyof typeof automationStepStructure];
export type AutomationBlockStep = Extract<
  AutomationStep,
  { type: TypeByRole<"block" | "loop"> }
>;
export function isAutomationBlockType(
  type: AutomationStep["type"],
): type is TypeByRole<"block" | "loop"> {
  return (
    automationStepStructure[type] === "block" ||
    automationStepStructure[type] === "loop"
  );
}
export function isAutomationMarkerType(
  type: AutomationStep["type"],
): type is TypeByRole<"branch" | "end"> {
  return (
    automationStepStructure[type] === "branch" ||
    automationStepStructure[type] === "end"
  );
}
export function isAutomationBlockStep(
  step: AutomationStep,
): step is AutomationBlockStep {
  return isAutomationBlockType(step.type);
}

export function isAutomationLoopType(
  type: AutomationStep["type"],
): type is TypeByRole<"loop"> {
  return automationStepStructure[type] === "loop";
}
export function isAutomationLoopStep(
  step: AutomationStep,
): step is Extract<AutomationStep, { type: TypeByRole<"loop"> }> {
  return isAutomationLoopType(step.type);
}
