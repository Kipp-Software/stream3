import { OperationError } from "@stream3/workflows/errors";
import {
  validateLiveCommand,
  type AccountConnection,
  type AutomationPlatformResult,
  type TwitchTitleOperation,
  type TwitchTitlePlan,
} from "@stream3/contracts";

import type { TwitchModerationDispatch } from "./twitch-shield.ts";
export type TwitchTitleAdmission =
  | { kind: "automation"; prepare?: (plan: TwitchTitlePlan) => Promise<void> }
  | { kind: "reserved-direct" };
export class TwitchTitleError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
export function titleFailure(
  state: TwitchModerationDispatch,
  error: unknown,
): AutomationPlatformResult {
  if (state.phase === "response") {
    if (state.status === 204) return { confirmed: true, titleSuccess: true };
    if ([400, 401].includes(state.status))
      throw new TwitchTitleError(
        "failure",
        `Twitch rejected the title update (HTTP ${state.status}). Check the title and broadcast management permission.`,
      );
  }
  if (state.phase !== "idle")
    throw new TwitchTitleError(
      "unknown",
      "Twitch did not confirm the title update. Check the channel title before trying again.",
    );
  if (error instanceof TwitchTitleError) throw error;
  throw new TwitchTitleError(
    "failure",
    "The Twitch title update could not be prepared. Check the title, connection and broadcast management permission.",
  );
}
export async function executeTwitchTitle(
  account: AccountConnection,
  operation: TwitchTitleOperation,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
  admission: TwitchTitleAdmission,
): Promise<AutomationPlatformResult> {
  if (admission.kind === "automation" && !admission.prepare)
    throw new TwitchTitleError(
      "failure",
      "Run Twitch title updates as an automation.",
    );
  if (
    !account.accountId ||
    !account.scopes.includes("channel:manage:broadcast")
  )
    throw new TwitchTitleError(
      "failure",
      "Reconnect Twitch in Connections to grant channel:manage:broadcast.",
    );
  // Preserve existing validation of the authored text before the legacy trim.
  const command = validateLiveCommand({
    provider: "twitch",
    action: "title",
    text: operation.text,
  });
  if (command.action !== "title")
    throw new TwitchTitleError("failure", "Invalid title command.");
  const plan: TwitchTitlePlan = {
    kind: "twitch-title",
    account_id: account.accountId,
    title: command.text.trim(),
  };
  check();
  if (admission.kind === "automation") await admission.prepare!({ ...plan });
  check();
  await request(
    `https://api.twitch.tv/helix/channels?${new URLSearchParams({ broadcaster_id: plan.account_id })}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: plan.title }),
    },
  );
  return { confirmed: true, titleSuccess: true };
}
