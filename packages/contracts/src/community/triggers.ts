import type {
  AutomationDefinition,
  AutomationSaved,
} from "../automation/automation";
import { automationValueTarget } from "../automation/automation-value-trigger";
import { pluginAssetHash } from "../plugins/assets";

type Trigger = AutomationDefinition["triggers"][number];
type Chat = Extract<Trigger, { type: "chat" }>;
export type CommandBinding = {
  trigger: number;
  commands: readonly (string | null)[];
};

export function triggerAccess(trigger: Trigger) {
  const status = trigger.enabled === false ? " · disabled" : "";
  if (trigger.type === "value") {
    const target = automationValueTarget(trigger.scope);
    const viewer =
      target.type === "viewer"
        ? " · " +
          target.platform +
          " · " +
          (target.userId ? "ID " + JSON.stringify(target.userId) : "all IDs") +
          (target.userLogin
            ? " · login " + JSON.stringify(target.userLogin)
            : "")
        : "";
    return (
      "value · " +
      target.persistence +
      " " +
      target.type +
      viewer +
      " · " +
      (trigger.key ? "key " + JSON.stringify(trigger.key) : "all keys") +
      " · " +
      JSON.stringify(trigger.match) +
      status
    );
  }
  if (trigger.type === "chat") {
    const {
      type,
      provider,
      commands,
      mode,
      permission,
      enabled: _,
      commandBindings,
      ...filters
    } = trigger;
    return (
      [
        type,
        provider,
        "all connected channels",
        mode ?? "command",
        ...(commands.length
          ? [
              (commandBindings ?? commands)
                .map((name) =>
                  name === null ? "disabled" : JSON.stringify(name),
                )
                .join(", "),
            ]
          : []),
        permission,
        ...Object.entries(filters).map(
          ([key, value]) => key + " " + JSON.stringify(value),
        ),
      ].join(" · ") + status
    );
  }
  const { type, ...fields } = trigger;
  return [
    type,
    ...Object.entries(fields).map(
      ([key, value]) =>
        key +
        " " +
        (key === "source" && value === ""
          ? "all providers"
          : JSON.stringify(value)),
    ),
  ].join(" · ");
}

export function commandBindingError(
  trigger: Chat,
  commands: CommandBinding["commands"],
) {
  if (
    !["command", "exact"].includes(trigger.mode ?? "command") ||
    commands.length !== trigger.commands.length
  )
    return "Command list changed. Review the deployment again.";
  const names = new Set<string>();
  for (const name of commands) {
    if (name === null) continue;
    if (
      !name.trim() ||
      name.length > 100 ||
      /[\p{Cc}]/u.test(name) ||
      ((trigger.mode ?? "command") === "command" && /\s/u.test(name))
    )
      return "Enter one command without spaces, or clear it to disable.";
    if (names.has(name.toLowerCase()))
      return "Use a different name for each command.";
    names.add(name.toLowerCase());
  }
}

/** Carry reviewed aliases only while their author-side targets still match.
 * Disabled aliases are intentional and must never silently become active. */
export function reviewedCommandBindings(
  definition: AutomationDefinition,
  active?: AutomationSaved,
): CommandBinding[] | undefined {
  const bindings: CommandBinding[] = [];
  if (!active || definition.id !== active.definition.id) return bindings;
  for (const [index, previous] of active.definition.triggers.entries()) {
    if (previous.type !== "chat" || !previous.commandBindings) continue;
    const next = definition.triggers[index];
    if (
      next?.type !== "chat" ||
      next.provider !== previous.provider ||
      (next.mode ?? "command") !== (previous.mode ?? "command") ||
      next.commands.length !== previous.commands.length ||
      next.commands.some((name, i) => name !== previous.commands[i])
    )
      return undefined;
    bindings.push({ trigger: index, commands: previous.commandBindings });
  }
  return bindings;
}

export function bindCommands(
  definition: AutomationDefinition,
  bindings: readonly CommandBinding[],
): AutomationDefinition {
  if (!bindings.length) return definition;
  const triggers = definition.triggers.slice();
  const seen = new Set<number>();
  for (const { trigger: index, commands } of bindings) {
    const trigger = triggers[index];
    if (!trigger || trigger.type !== "chat" || seen.has(index))
      throw Error("Unknown or duplicate chat trigger");
    const error = commandBindingError(trigger, commands);
    if (error) throw Error(error);
    seen.add(index);
    triggers[index] = { ...trigger, commandBindings: [...commands] };
  }
  return { ...definition, triggers };
}

type Participant = Pick<AutomationSaved, "revision"> & {
  id: string;
  name: string;
  index: number;
  trigger: Chat;
  conditionMatch: AutomationDefinition["conditionMatch"];
  conditions: AutomationDefinition["conditions"];
};
function canShareViewer(a: Participant, b: Participant) {
  // Role thresholds are nested. A broadcaster can satisfy all of them.
  const allow = a.trigger.allowUsers?.length
    ? a.trigger.allowUsers
    : b.trigger.allowUsers;
  if (
    allow?.length &&
    !allow.some((user) =>
      [a, b].every(
        ({ trigger: t }) =>
          (!t.allowUsers?.length || t.allowUsers.includes(user)) &&
          !t.denyUsers?.includes(user),
      ),
    )
  )
    return false;
  // Only suppress an overlap for provably disjoint input filters. Conditions
  // may also refer to mutable state, so retain uncertain matches for review.
  if (a.conditionMatch === "any" || b.conditionMatch === "any") return true;
  return !a.conditions.some(
    (c) =>
      c.operator === "equals" &&
      ["channel_id", "userId", "role", "username"].includes(c.field) &&
      b.conditions.some(
        (other) =>
          other.field === c.field &&
          other.operator === "equals" &&
          other.value !== c.value,
      ),
  );
}

export function commandOverlaps(
  definitions: readonly AutomationSaved[],
  selected: ReadonlySet<string>,
  alreadyApproved?: (a: Participant, b: Participant) => boolean,
) {
  const groups = new Map<
    string,
    { participants: Participant[]; command: string }
  >();
  for (const {
    definition: { id, name, triggers, conditions, conditionMatch },
    enabled,
    revision,
  } of definitions) {
    if (!enabled) continue;
    for (const [index, trigger] of triggers.entries()) {
      if (
        trigger.type !== "chat" ||
        trigger.enabled === false ||
        !["command", "exact"].includes(trigger.mode ?? "command")
      )
        continue;
      const verbs = new Set<string>();
      for (const item of trigger.commandBindings ?? trigger.commands) {
        const verb = item?.trim().split(/\s+/, 1)[0]?.toLowerCase();
        if (!verb || verbs.has(verb)) continue;
        verbs.add(verb);
        const key = JSON.stringify([trigger.provider, verb]);
        const group = groups.get(key) ?? { participants: [], command: verb };
        group.participants.push({
          id,
          revision,
          name,
          index,
          trigger,
          conditionMatch,
          conditions,
        });
        groups.set(key, group);
      }
    }
  }
  const overlaps = [];
  for (const [key, { participants, command }] of groups) {
    if (
      participants.length < 2 ||
      !participants.some((p) => selected.has(p.id))
    )
      continue;
    const conflicts = participants.filter((a) =>
      participants.some((b) => {
        if (a.id === b.id || (!selected.has(a.id) && !selected.has(b.id)))
          return false;
        if (alreadyApproved?.(a, b)) return false;
        if (a.trigger.mode === "exact" && b.trigger.mode === "exact") {
          const exact = new Set(
            (a.trigger.commandBindings ?? a.trigger.commands).map((x) =>
              x?.toLowerCase(),
            ),
          );
          if (
            !(b.trigger.commandBindings ?? b.trigger.commands).some(
              (x) =>
                x &&
                x.trim().toLowerCase().split(/\s+/, 1)[0] === command &&
                exact.has(x.toLowerCase()),
            )
          )
            return false;
        }
        return canShareViewer(a, b);
      }),
    );
    if (conflicts.length)
      overlaps.push({
        key,
        command,
        participants: conflicts.sort((a, b) =>
          a.id < b.id ? -1 : a.id > b.id ? 1 : a.index - b.index,
        ),
      });
  }
  return overlaps.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

export function commandApproval(overlaps: ReturnType<typeof commandOverlaps>) {
  // SQLite JSON and typed HTTP decoding can emit properties in different orders.
  return pluginAssetHash(
    new TextEncoder().encode(
      JSON.stringify(overlaps, (_key, value: unknown) =>
        value && typeof value === "object" && !Array.isArray(value)
          ? Object.fromEntries(
              Object.entries(value).sort(([a], [b]) =>
                a < b ? -1 : a > b ? 1 : 0,
              ),
            )
          : value,
      ),
    ),
  );
}
