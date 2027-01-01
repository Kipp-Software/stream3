import {
  getSourceRangeDescriptor,
  suspendedByShowMode,
  type AutomationSaved,
  type AutomationInput,
  type AutomationRuntimeFields,
} from "@stream3/contracts";
import {
  enumerateAutomationMatches,
  firstWordsInput,
  type AutomationMatch,
} from "./input.ts";
export type SelectedAutomationMatch = Extract<
  AutomationMatch,
  { matched: true }
>;
const rank = { any: 0, range: 1, exact: 2 } as const;
/** One bounded input/catalog selection; existing definitions without opt-in stay independent. */
export function selectSourceRangeInputs(
  catalog: readonly AutomationSaved[],
  input: AutomationInput,
  stored: AutomationRuntimeFields,
  showModes: Parameters<typeof suspendedByShowMode>[0],
) {
  const candidates: Array<{
    id: string;
    match: SelectedAutomationMatch;
    cohort?: string;
    rank: number;
    always: boolean;
  }> = [];
  const rejected = new Map<string, string>();
  const best = new Map<string, number>();
  for (const item of catalog) {
    const id = item.definition.id;
    if (input.valueTriggerChain?.includes(id)) continue;
    const local = firstWordsInput(item.definition, input);
    const result = enumerateAutomationMatches(item.definition, local, stored);
    if (!result.matches.length) {
      rejected.set(id, result.reason);
      continue;
    }
    if (!item.enabled) {
      rejected.set(id, "disabled");
      continue;
    }
    if (suspendedByShowMode(showModes, id, local)) {
      rejected.set(id, "show-mode");
      continue;
    }
    for (const match of result.matches) {
      const trigger = item.definition.triggers[match.triggerIndex]!;
      const descriptor =
        trigger.type === "event" && trigger.sourceRange
          ? getSourceRangeDescriptor(trigger)
          : undefined;
      const cohort = descriptor
        ? JSON.stringify([
            input.source,
            input.event,
            descriptor.cohort,
            descriptor.dimension,
          ])
        : undefined;
      const value = descriptor ? rank[descriptor.rank] : 0;
      const always =
        trigger.type === "event" && trigger.sourceRange?.alwaysRun === true;
      candidates.push({ id, match, cohort, rank: value, always });
      if (cohort) best.set(cohort, Math.max(best.get(cohort) ?? 0, value));
    }
  }
  const selected = new Map<string, SelectedAutomationMatch>();
  for (const candidate of candidates) {
    if (
      candidate.cohort &&
      !candidate.always &&
      candidate.rank !== best.get(candidate.cohort)
    ) {
      if (!selected.has(candidate.id))
        rejected.set(candidate.id, "source-range");
      continue;
    }
    const previous = selected.get(candidate.id);
    if (!previous || candidate.match.triggerIndex < previous.triggerIndex)
      selected.set(candidate.id, candidate.match);
    rejected.delete(candidate.id);
  }
  return { selected, rejected };
}
