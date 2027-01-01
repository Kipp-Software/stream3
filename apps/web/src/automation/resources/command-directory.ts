import {
  newAutomation,
  type AutomationDefinition,
  type AutomationInput,
} from "@stream3/contracts";

export type CommandAction = {
  definition: AutomationDefinition;
  revision: number;
  dirty: boolean;
  enabled: boolean;
  liveDefinition?: AutomationDefinition;
};
export type CommandTrigger = Extract<
  AutomationDefinition["triggers"][number],
  { type: "chat" }
>;
export type CommandRow = CommandAction & {
  key: string;
  triggerIndex: number;
  trigger: CommandTrigger;
  conflicts: string[];
  pendingDeployment: boolean;
};

/** Commands remain a projection of action triggers, including unfinished local edits. */
export function commandRows(actions: readonly CommandAction[]): CommandRow[] {
  const rows = actions.flatMap((action) =>
    action.definition.triggers.flatMap((trigger, triggerIndex) =>
      trigger.type === "chat" && (trigger.mode ?? "command") === "command"
        ? [
            {
              ...action,
              key: `${action.definition.id}:${triggerIndex}`,
              triggerIndex,
              trigger,
              conflicts: [] as string[],
              pendingDeployment:
                !!action.enabled &&
                JSON.stringify(action.liveDefinition) !==
                  JSON.stringify(action.definition),
            },
          ]
        : [],
    ),
  );
  const owners = new Map<string, Set<string>>();
  for (const row of rows)
    for (const alias of row.trigger.commands) {
      if (!alias) continue;
      const key = `${row.trigger.provider}:${alias.toLowerCase()}`;
      const matches = owners.get(key) ?? new Set<string>();
      matches.add(row.key);
      owners.set(key, matches);
    }
  return rows.map((row) => ({
    ...row,
    conflicts: [
      ...new Set(
        row.trigger.commands.filter(
          (alias) =>
            (owners.get(`${row.trigger.provider}:${alias.toLowerCase()}`)
              ?.size ?? 0) > 1,
        ),
      ),
    ],
  }));
}
export function filterCommands(
  rows: readonly CommandRow[],
  query: string,
  provider: string,
  status: string,
): CommandRow[] {
  const search = query.trim().toLowerCase();
  return rows.filter(
    (row) =>
      (provider === "all" || row.trigger.provider === provider) &&
      (status === "all" ||
        (status === "enabled"
          ? row.enabled
          : status === "disabled"
            ? !row.enabled
            : row.conflicts.length > 0)) &&
      [
        row.definition.name,
        ...row.trigger.commands,
        row.trigger.permission,
        row.trigger.provider,
      ].some((value) => value.toLowerCase().includes(search)),
  );
}
export function updateCommand(
  row: CommandRow,
  trigger: CommandTrigger,
): AutomationDefinition {
  return {
    ...row.definition,
    triggers: row.definition.triggers.map((value, index) =>
      index === row.triggerIndex ? trigger : value,
    ),
  };
}
export function newCommandAction(id: string): AutomationDefinition {
  return {
    ...newAutomation(id),
    name: "New command",
    triggers: [
      {
        type: "chat",
        provider: "twitch",
        mode: "command",
        commands: ["!hello"],
        permission: "everyone",
      },
    ],
    steps: [{ type: "chat", provider: "twitch", text: "Hello, {{name}}!" }],
  };
}
export function commandSample(
  source: CommandTrigger["provider"],
  message: string,
  role: CommandTrigger["permission"],
  userId: string,
): AutomationInput {
  const words = message.trim().split(/\s+/);
  return {
    id: crypto.randomUUID(),
    type: "chat",
    source,
    event: "",
    userId,
    fields: {
      message,
      command: words[0].toLowerCase(),
      args: words.slice(1).join(" "),
      role,
      name: "Alex",
      firstMessage: false,
    },
  };
}
