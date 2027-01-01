import { OperationError } from "@stream3/workflows/errors";
import { decodeTwitchModerationTarget } from "./twitch-moderation-target.ts";
import {
  normalizeTwitchUserLogin,
  twitchWarningReasonError,
  twitchWarnResult,
  type AccountConnection,
  type AutomationPlatformOperation,
  type AutomationPlatformResult,
  type TwitchWarnPlan,
} from "@stream3/contracts";

import type { TwitchModerationDispatch } from "./twitch-shield.ts";
export type TwitchWarnOperation = Extract<
  AutomationPlatformOperation,
  { type: "warn" }
>;
export class TwitchWarnError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
export function warnFailure(
  state: TwitchModerationDispatch,
  target: TwitchWarnPlan | undefined,
  error: unknown,
): AutomationPlatformResult {
  if (state.phase === "response") {
    if (target && state.status === 200) return twitchWarnResult(target, true);
    if (target && [400, 403, 409, 429].includes(state.status))
      return twitchWarnResult(target, false);
    if (state.status === 401)
      throw new TwitchWarnError(
        "failure",
        "Reconnect Twitch in Connections to authorize warnings.",
      );
  }
  if (state.phase !== "idle")
    throw new TwitchWarnError(
      "unknown",
      "Twitch did not confirm the warning. Check moderation activity before trying again.",
    );
  if (error instanceof TwitchWarnError) throw error;
  throw new TwitchWarnError(
    "failure",
    "The warning could not be prepared. Check the Twitch connection and try again.",
  );
}
export async function executeTwitchWarn(
  account: AccountConnection,
  operation: TwitchWarnOperation,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
  capture: (plan: TwitchWarnPlan) => void,
  prepare?: (plan: TwitchWarnPlan) => Promise<void>,
): Promise<AutomationPlatformResult> {
  if (!prepare)
    throw new TwitchWarnError("failure", "Run warnings as an automation.");
  const login = normalizeTwitchUserLogin(operation.userLogin);
  if (!login)
    throw new TwitchWarnError(
      "failure",
      "Enter a Twitch login using 1–25 letters, numbers, or underscores.",
    );
  const reasonError = twitchWarningReasonError(operation.reason);
  if (reasonError) throw new TwitchWarnError("failure", reasonError);
  if (!account.scopes.includes("moderator:manage:warnings"))
    throw new TwitchWarnError(
      "failure",
      "Reconnect Twitch in Connections to grant moderator:manage:warnings.",
    );
  const target = decodeTwitchModerationTarget(
    await request(
      `https://api.twitch.tv/helix/users?${new URLSearchParams({ login })}`,
    ),
    login,
  );
  check();
  if (target.id === account.accountId)
    throw new TwitchWarnError("failure", "You cannot warn your own account.");
  const plan: TwitchWarnPlan = {
    kind: "twitch-warn",
    account_id: account.accountId!,
    target_id: target.id,
    target_login: target.login,
    target_name: target.name,
  };
  capture({ ...plan });
  await prepare({ ...plan });
  check();
  const query = new URLSearchParams({
    broadcaster_id: account.accountId!,
    moderator_id: account.accountId!,
  });
  await request(`https://api.twitch.tv/helix/moderation/warnings?${query}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      data: { user_id: target.id, reason: operation.reason },
    }),
  });
  return twitchWarnResult(plan, true);
}
