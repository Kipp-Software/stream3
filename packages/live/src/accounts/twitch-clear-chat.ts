import { OperationError } from "@stream3/workflows/errors";
import type {
  AccountConnection,
  AutomationPlatformResult,
  TwitchClearChatPlan,
} from "@stream3/contracts";

import type { TwitchModerationDispatch } from "./twitch-shield.ts";
export type TwitchClearChatAdmission =
  | {
      kind: "automation";
      prepare?: (plan: TwitchClearChatPlan) => Promise<void>;
    }
  | { kind: "reserved-direct"; accountId: string };
export class TwitchClearChatError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
export function clearChatFailure(
  state: TwitchModerationDispatch,
  error: unknown,
): AutomationPlatformResult {
  if (state.phase === "response") {
    if (state.status === 204) return { clearSuccess: true };
    if ([400, 401, 403].includes(state.status))
      throw new TwitchClearChatError(
        "failure",
        `Twitch rejected clearing chat (HTTP ${state.status}). Check chat moderation permission.`,
      );
  }
  if (state.phase !== "idle")
    throw new TwitchClearChatError(
      "unknown",
      "Twitch did not confirm clearing chat. Check the channel before trying again.",
    );
  if (error instanceof TwitchClearChatError) throw error;
  throw new TwitchClearChatError(
    "failure",
    "Clearing Twitch chat could not be prepared. Check the connection and chat moderation permission.",
  );
}
export async function executeTwitchClearChat(
  account: AccountConnection,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
  capture: (plan: TwitchClearChatPlan) => void,
  admission: TwitchClearChatAdmission,
): Promise<AutomationPlatformResult> {
  if (admission.kind === "automation" && !admission.prepare)
    throw new TwitchClearChatError(
      "failure",
      "Run clearing chat as an automation.",
    );
  if (
    !account.accountId ||
    !account.scopes.includes("moderator:manage:chat_messages")
  )
    throw new TwitchClearChatError(
      "failure",
      "Reconnect Twitch to grant moderator:manage:chat_messages.",
    );
  const plan: TwitchClearChatPlan = {
    kind: "twitch-clear-chat",
    account_id: account.accountId,
    moderator_id: account.accountId,
  };
  check();
  capture({ ...plan });
  if (admission.kind === "automation") await admission.prepare!({ ...plan });
  check();
  await request(
    `https://api.twitch.tv/helix/moderation/chat?${new URLSearchParams({ broadcaster_id: plan.account_id, moderator_id: plan.moderator_id })}`,
    { method: "DELETE" },
  );
  return { clearSuccess: true };
}
