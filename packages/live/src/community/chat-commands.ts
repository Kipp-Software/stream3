import type {
  AutomationRun,
  CommunityResources,
  CommunitySettingValues,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";
import type { Workflow } from "@stream3/workflows";

export type CommandHistory = { input: string; at: number }[];
export type CommandAuthorization = (
  appId: string,
  run: AutomationRun,
  text: string,
  phase: "check" | "dispatch",
) => Workflow<void>;
export function reserveTwitchCommand(
  rule: CommunityResources["twitchCommands"],
  values: CommunitySettingValues,
  input: AutomationRun["input"],
  text: string,
  history: CommandHistory = [],
  now = Date.now(),
): CommandHistory {
  const origin = input.twitchChatOrigin;
  if (
    !rule ||
    !origin ||
    values[rule.enabled] !== true ||
    !rule.commands.includes(text) ||
    input.type !== "chat" ||
    input.source !== "twitch" ||
    typeof input.fields.message !== "string" ||
    input.fields.message.trimStart().startsWith("!") ||
    !input.id ||
    input.fields.channel_id !== origin.accountId ||
    origin.accountId !== values[rule.account] ||
    input.userId !== values[rule.sender] ||
    !/^\d{1,64}$/u.test(input.userId) ||
    input.userId === origin.accountId ||
    origin.observedAt > now ||
    origin.observedAt < now - 30000
  )
    throw new RequestError(
      "Check the approved command, Twitch account, opt-in and fresh bot message.",
      403,
    );
  const recent = history.filter((r) => r.at > now - 60000);
  if (
    recent.length >= 10 ||
    recent.some((r) => r.input === input.id || r.at > now - 1000)
  )
    throw new RequestError(
      "Twitch command already attempted or rate limit reached.",
      429,
    );
  return [...recent, { input: input.id, at: now }];
}
