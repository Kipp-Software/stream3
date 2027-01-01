import type { AutomationCondition } from "./automation";
export const interactionEndStatuses = {
  poll_end: ["completed", "terminated", "archived"],
  prediction_end: ["resolved", "canceled"],
} as const;
export type InteractionEndEvent = keyof typeof interactionEndStatuses;
export type InteractionStatusPreset =
  | (typeof interactionEndStatuses)[InteractionEndEvent][number]
  | "all";
const isPreset = (event: InteractionEndEvent, condition: AutomationCondition) =>
  condition.field === "status" &&
  condition.operator === "equals" &&
  interactionEndStatuses[event].some((status) => status === condition.value);
/** Replace only recognized equal-status conditions for this interaction family. */
export function setInteractionStatusPreset<Event extends InteractionEndEvent>(
  event: Event,
  conditions: readonly AutomationCondition[],
  status: (typeof interactionEndStatuses)[NoInfer<Event>][number] | "all",
): AutomationCondition[] {
  if (
    status !== "all" &&
    !interactionEndStatuses[event].some((value) => value === status)
  )
    throw new Error("Choose a supported ending status for this interaction.");
  const retained = conditions.filter(
    (condition) => !isPreset(event, condition),
  );
  return status === "all"
    ? retained
    : [...retained, { field: "status", operator: "equals", value: status }];
}
export function interactionStatusPreset(
  event: InteractionEndEvent,
  conditions: readonly AutomationCondition[],
): InteractionStatusPreset | "custom" {
  const matches = conditions.filter(
    (condition) => condition.field === "status",
  );
  return !matches.length
    ? "all"
    : matches.length === 1 && isPreset(event, matches[0]!)
      ? (matches[0]!.value as InteractionStatusPreset)
      : "custom";
}
