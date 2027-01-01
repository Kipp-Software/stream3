import { publishedStepId, publishedTriggerId } from "./trigger-identity.ts";
import { commandOverlaps, type AutomationSaved } from "@stream3/contracts";
import type { coreControlOverrides } from "./core-control-schema.ts";

// Runtime overrides leave command membership alone. Trigger positions and
// scopes stay fixed for the same published revision.
export function unreviewedCommandPair(
  effective: readonly AutomationSaved[],
  selected: ReadonlySet<string>,
  ...approved: ReadonlyMap<string, AutomationSaved>[]
) {
  const active = (
    catalog: ReadonlyMap<string, AutomationSaved>,
    { id, index }: { id: string; index: number },
  ) => {
    const item = catalog.get(id);
    const trigger = item?.definition.triggers[index];
    return !!item?.enabled && !!trigger && trigger.enabled !== false;
  };
  return commandOverlaps(effective, selected, (a, b) =>
    approved.some((catalog) => active(catalog, a) && active(catalog, b)),
  )[0];
}

export function applyCoreRuntimeOverride(
  saved: AutomationSaved,
  row: typeof coreControlOverrides.$inferSelect | undefined,
): AutomationSaved {
  if (!row || row.revision !== saved.revision) return saved;
  return {
    ...saved,
    controlRevision: row.json.version,
    enabled: row.json.enabled ?? saved.enabled,
    definition: {
      ...saved.definition,
      triggers: saved.definition.triggers.map((trigger) => {
        const id = publishedTriggerId(trigger);
        const enabled = row.json.triggers[id];
        const seconds = row.json.intervals[id];
        const current =
          enabled === undefined ? trigger : { ...trigger, enabled };
        const durations = row.json.durations[id];
        if (current.type === "chat" && durations)
          return {
            ...current,
            cooldownSeconds: durations.global ?? current.cooldownSeconds,
            userCooldownSeconds: durations.users ?? current.userCooldownSeconds,
          };
        if (current.type !== "timer" || seconds === undefined) return current;
        const { maxSeconds: _maxSeconds, ...fixed } = current;
        return { ...fixed, seconds };
      }),
      steps: saved.definition.steps.map((step) => {
        const override = row.json.steps[publishedStepId(step)];
        if (!override) return step;
        return {
          ...step,
          ...(override.enabled !== undefined
            ? { enabled: override.enabled }
            : {}),
          ...(step.type === "choice" && override.weight !== undefined
            ? { weight: override.weight }
            : {}),
        };
      }),
    },
  };
}
