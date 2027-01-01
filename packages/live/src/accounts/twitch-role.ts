import { OperationError } from "@stream3/workflows/errors";
import {
  normalizeTwitchUserLogin,
  type AccountConnection,
  type AutomationPlatformOperation,
  type AutomationPlatformResult,
  type TwitchRolePlan,
} from "@stream3/contracts";

import { decodeTwitchLoginTarget } from "./twitch-moderation-target.ts";
import type { TwitchModerationDispatch } from "./twitch-shield.ts";
export type TwitchRoleOperation = Extract<
  AutomationPlatformOperation,
  { type: "role-update" }
>;
export class TwitchRoleError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
export function roleFailure(
  operation: TwitchRoleOperation,
  state: TwitchModerationDispatch,
  error: unknown,
): AutomationPlatformResult {
  if (state.phase === "response") {
    if (state.status === 204) return { acknowledged: true };
    if (state.status === 401)
      throw new TwitchRoleError(
        "failure",
        "Reconnect Twitch in Connections to authorize role changes.",
      );
    if (
      [400, 403, 422, 429].includes(state.status) ||
      (operation.role === "vip" &&
        (state.status === 404 ||
          (operation.action === "add" && [409, 425].includes(state.status))))
    )
      throw new TwitchRoleError(
        "failure",
        "Twitch rejected the role change. Check current roles, eligibility, and permissions before trying again.",
      );
  }
  if (state.phase !== "idle")
    throw new TwitchRoleError(
      "unknown",
      "Twitch did not confirm the role change. Check the current role before trying again.",
    );
  if (error instanceof TwitchRoleError) throw error;
  throw new TwitchRoleError(
    "failure",
    "The role change could not be prepared. Check the Twitch connection and target.",
  );
}
export async function executeTwitchRole(
  account: AccountConnection,
  operation: TwitchRoleOperation,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
  prepare?: (plan: TwitchRolePlan) => Promise<void>,
  beforeMutation?: (plan: TwitchRolePlan) => Promise<void>,
): Promise<AutomationPlatformResult> {
  if (
    operation.broadcasterId !== undefined &&
    operation.broadcasterId !== account.accountId
  )
    throw new TwitchRoleError(
      "failure",
      "The reviewed Twitch broadcaster changed. Check the channel before resuming.",
    );
  if (!prepare)
    throw new TwitchRoleError("failure", "Run role changes as an automation.");
  const scope =
    operation.role === "moderator"
      ? "channel:manage:moderators"
      : "channel:manage:vips";
  if (!account.scopes.includes(scope))
    throw new TwitchRoleError(
      "failure",
      `Reconnect Twitch in Connections to grant ${scope}.`,
    );
  if (!account.accountId || !/^[1-9][0-9]{0,99}$/.test(account.accountId))
    throw new TwitchRoleError(
      "failure",
      "The connected Twitch account identity is unavailable.",
    );
  const common = {
    kind: "twitch-role" as const,
    account_id: account.accountId,
    role: operation.role,
    action: operation.action,
  };
  let plan: TwitchRolePlan;
  if (operation.userLogin !== undefined) {
    const login = normalizeTwitchUserLogin(operation.userLogin);
    if (!login)
      throw new TwitchRoleError(
        "failure",
        "Enter a Twitch login using 1–25 letters, numbers, or underscores.",
      );
    const target = decodeTwitchLoginTarget(
      await request(
        `https://api.twitch.tv/helix/users?${new URLSearchParams({ login })}`,
      ),
      login,
    );
    plan = {
      ...common,
      target_mode: "login",
      target_id: target.id,
      target_login: target.login,
    };
  } else {
    if (!operation.userId || !/^[1-9][0-9]{0,99}$/.test(operation.userId))
      throw new TwitchRoleError(
        "failure",
        "Enter a complete numeric Twitch user ID of at most 100 digits.",
      );
    plan = { ...common, target_mode: "id", target_id: operation.userId };
  }
  check();
  if (plan.target_id === account.accountId)
    throw new TwitchRoleError(
      "failure",
      "You cannot change your own channel role here.",
    );
  await prepare({ ...plan });
  check();
  if (beforeMutation) await beforeMutation(plan);
  check();
  const path =
    operation.role === "moderator" ? "moderation/moderators" : "channels/vips";
  await request(
    `https://api.twitch.tv/helix/${path}?${new URLSearchParams({ broadcaster_id: account.accountId, user_id: plan.target_id })}`,
    { method: operation.action === "add" ? "POST" : "DELETE" },
  );
  return { acknowledged: true };
}
