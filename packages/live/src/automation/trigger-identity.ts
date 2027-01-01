import { randomUUID } from "node:crypto";
import type { AutomationDefinition, AutomationSaved } from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";

type Trigger = AutomationDefinition["triggers"][number];

/** Public IDs are immutable within an action. Names, positions and enabled
 * state are presentation or configuration, never targets for mutations. */
export function publishedTriggerId(trigger: Trigger): string {
  if (!trigger.triggerId)
    throw new RequestError("Missing published trigger ID", 409);
  return trigger.triggerId;
}

function signature(trigger: Trigger) {
  if (trigger.type === "chat" && (trigger.mode ?? "command") === "command")
    return JSON.stringify([
      "command",
      trigger.provider,
      ...(trigger.commandBindings ?? trigger.commands)
        .filter((n) => n !== null)
        .map((n) => n.toLowerCase())
        .sort(),
    ]);
  const { triggerId: _id, enabled: _enabled, ...settings } = trigger;
  return JSON.stringify(settings);
}

export function publishedStepId(
  step: AutomationDefinition["steps"][number],
): string {
  if (!step.stepId) throw new RequestError("Missing published step ID", 409);
  return step.stepId;
}

function stepSignature({
  stepId: _id,
  comment: _comment,
  enabled: _enabled,
  ...body
}: AutomationDefinition["steps"][number]) {
  return JSON.stringify(body);
}

/** Explicit IDs follow edits. Anonymous declarations can reuse only an
 * equivalent anonymous predecessor, once, in occurrence order. IDs minted
 * here belong to the publication, never the author's draft or receipt. */
function bindIds<T>(
  label: string,
  current: readonly T[],
  previous: readonly T[] | undefined,
  authored: readonly T[] | undefined,
  id: (item: T) => string | undefined,
  key: (item: T) => string,
  assign: (item: T, id: string) => T,
) {
  const explicit = new Set<string>();
  for (const item of current) {
    const name = id(item);
    if (!name) continue;
    if (explicit.has(name))
      throw new RequestError("Duplicate " + label + " ID", 400);
    explicit.add(name);
  }
  const available = new Map<string, string[]>();
  previous?.forEach((item, index) => {
    if (authored?.[index] && id(authored[index])) return;
    const name = id(item);
    if (!name || explicit.has(name)) return;
    const match = key(item);
    const ids = available.get(match) ?? [];
    ids.push(name);
    available.set(match, ids);
  });
  return current.map((item) =>
    id(item)
      ? item
      : assign(item, available.get(key(item))?.shift() ?? randomUUID()),
  );
}

export function bindAutomationIds(
  definition: AutomationDefinition,
  previous: AutomationSaved | undefined,
  authored: AutomationDefinition | undefined,
): AutomationDefinition {
  return {
    ...definition,
    steps: bindIds(
      "step",
      definition.steps,
      previous?.definition.steps,
      authored?.steps,
      (s) => s.stepId,
      stepSignature,
      (s, stepId) => ({ ...s, stepId }),
    ),
    triggers: bindIds(
      "trigger",
      definition.triggers,
      previous?.definition.triggers,
      authored?.triggers,
      (t) => t.triggerId,
      signature,
      (t, triggerId) => ({ ...t, triggerId }),
    ),
  };
}

export function timerClockId(actionId: string, trigger: Trigger) {
  return trigger.type + ":" + actionId + ":" + publishedTriggerId(trigger);
}

export function changedTimerClocks(
  previous: AutomationDefinition | undefined,
  next: AutomationDefinition | undefined,
  now: number,
) {
  const old = new Map(
    previous?.triggers.flatMap((t) =>
      t.type === "timer" || t.type === "cron"
        ? [[timerClockId(previous.id, t), signature(t)] as const]
        : [],
    ) ?? [],
  );
  const start: { id: string; time: number }[] = [];
  for (const t of next?.triggers ?? []) {
    if (!next || (t.type !== "timer" && t.type !== "cron")) continue;
    const id = timerClockId(next.id, t);
    if (old.get(id) === signature(t)) {
      old.delete(id);
      continue;
    }
    if (t.type === "timer" && t.first !== "immediate")
      start.push({ id, time: now });
  }
  return { remove: [...old.keys()].flatMap((id) => [id, "next:" + id]), start };
}
