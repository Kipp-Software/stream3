import { OperationError } from "@stream3/workflows/errors";
import {
  normalizeTwitchUserLogin,
  type AccountConnection,
  type AutomationPlatformOperation,
  type AutomationPlatformResult,
  type TwitchSuspiciousStatusPlan,
} from "@stream3/contracts";

import { decodeTwitchLoginTarget } from "./twitch-moderation-target.ts";
import type { TwitchModerationDispatch } from "./twitch-shield.ts";
export type TwitchSuspiciousStatusOperation = Extract<
  AutomationPlatformOperation,
  { type: "suspicious-status" }
>;
export class TwitchSuspiciousStatusError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
export function suspiciousStatusFailure(
  state: TwitchModerationDispatch,
  error: unknown,
): AutomationPlatformResult {
  if (state.phase === "response") {
    if (state.status === 200) return { acknowledged: true };
    if (state.status === 401)
      throw new TwitchSuspiciousStatusError(
        "failure",
        "Reconnect Twitch in Connections to authorize suspicious status changes.",
      );
    if ([400, 403].includes(state.status))
      throw new TwitchSuspiciousStatusError(
        "failure",
        "Twitch rejected the suspicious status change. Check target eligibility and permissions before trying again.",
      );
  }
  if (state.phase !== "idle")
    throw new TwitchSuspiciousStatusError(
      "unknown",
      "Twitch did not confirm the suspicious status change. Check the current suspicious status before trying again.",
    );
  if (error instanceof TwitchSuspiciousStatusError) throw error;
  throw new TwitchSuspiciousStatusError(
    "failure",
    "The suspicious status change could not be prepared. Check the Twitch connection and target.",
  );
}
export async function executeTwitchSuspiciousStatus(
  account: AccountConnection,
  operation: TwitchSuspiciousStatusOperation,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
  prepare?: (plan: TwitchSuspiciousStatusPlan) => Promise<void>,
): Promise<AutomationPlatformResult> {
  if (!prepare)
    throw new TwitchSuspiciousStatusError(
      "failure",
      "Run suspicious status changes as an automation.",
    );
  const scope = "moderator:manage:suspicious_users";
  if (!account.scopes.includes(scope))
    throw new TwitchSuspiciousStatusError(
      "failure",
      `Reconnect Twitch in Connections to grant ${scope}.`,
    );
  if (!account.accountId || !/^[1-9][0-9]{0,99}$/.test(account.accountId))
    throw new TwitchSuspiciousStatusError(
      "failure",
      "The connected Twitch account identity is unavailable.",
    );
  const common = {
    kind: "twitch-suspicious-status" as const,
    account_id: account.accountId,
    status: operation.status,
  };
  let plan: TwitchSuspiciousStatusPlan;
  if (operation.userLogin !== undefined) {
    const login = normalizeTwitchUserLogin(operation.userLogin);
    if (!login)
      throw new TwitchSuspiciousStatusError(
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
      throw new TwitchSuspiciousStatusError(
        "failure",
        "Enter a complete numeric Twitch user ID of at most 100 digits.",
      );
    plan = { ...common, target_mode: "id", target_id: operation.userId };
  }
  check();
  if (plan.target_id === account.accountId)
    throw new TwitchSuspiciousStatusError(
      "failure",
      "You cannot change your own suspicious status here.",
    );
  await prepare({ ...plan });
  check();
  const query = new URLSearchParams({
    broadcaster_id: plan.account_id,
    moderator_id: plan.account_id,
  });
  const statuses = {
    monitored: "ACTIVE_MONITORING",
    restricted: "RESTRICTED",
    none: null,
  } satisfies Record<TwitchSuspiciousStatusPlan["status"], string | null>;
  const status = statuses[plan.status];
  if (status === null) query.set("user_id", plan.target_id);
  await request(
    `https://api.twitch.tv/helix/moderation/suspicious_users?${query}`,
    status === null
      ? { method: "DELETE" }
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ user_id: plan.target_id, status }),
        },
  );
  return { acknowledged: true };
}
