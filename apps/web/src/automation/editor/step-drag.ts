import type { AutomationStep } from "@stream3/contracts";
import { moveAutomationStep, type AutomationDrop } from "./authoring";

export type StepDropTarget = {
  id: string;
  drop: AutomationDrop;
  label: string;
};
export type StepDragSlot = {
  index?: number;
  zone?: string;
  top: number;
  bottom: number;
  left: number;
  right: number;
};

/** Keep the last valid landing through gaps, the source, and forbidden descendants.
 * A small midpoint dead band prevents hand tremor from alternating adjacent slots. */
export function stepDropAt(
  steps: readonly AutomationStep[],
  source: number,
  slots: readonly StepDragSlot[],
  targets: readonly StepDropTarget[],
  x: number,
  y: number,
  previous: StepDropTarget | null,
): StepDropTarget | null {
  const slot = slots.find(
    (r) => y >= r.top && y <= r.bottom && x >= r.left && x <= r.right,
  );
  let target: StepDropTarget | undefined;
  if (slot?.zone) target = targets.find((t) => t.id === slot.zone);
  else if (slot?.index !== undefined) {
    const index = slot.index;
    const midpoint = (slot.top + slot.bottom) / 2;
    if (
      previous &&
      (previous.id === `before:${index}` || previous.id === `after:${index}`) &&
      Math.abs(y - midpoint) < 6
    )
      return previous;
    const type = y < midpoint ? "before" : "after";
    target = {
      id: `${type}:${index}`,
      drop: { type, index },
      label: `${type} step ${index + 1}`,
    };
  }
  return target && moveAutomationStep(steps, source, target.drop)
    ? target
    : previous;
}
