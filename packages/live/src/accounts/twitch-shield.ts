import { OperationError } from "@stream3/workflows/errors";
import type {
  AccountConnection,
  AutomationPlatformOperation,
  AutomationPlatformResult,
  TwitchShieldModePlan,
} from "@stream3/contracts";
import { isProviderTimestamp } from "@stream3/providers/provider-time";

export type TwitchShieldOperation = Extract<
  AutomationPlatformOperation,
  { type: "shield-mode-get" | "shield-mode-update" }
>;
export class TwitchShieldModeError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
export type TwitchModerationDispatch =
  | { phase: "idle" }
  | { phase: "dispatched" }
  | { phase: "response"; status: number };
export function shieldFailure(
  state: TwitchModerationDispatch,
  error: unknown,
): AutomationPlatformResult {
  if (state.phase === "response" && state.status >= 200 && state.status < 300)
    return { acknowledged: true, changed: true };
  if (
    state.phase !== "idle" &&
    !(state.phase === "response" && state.status >= 400 && state.status < 500)
  )
    throw new TwitchShieldModeError(
      "unknown",
      "Twitch did not confirm the Shield Mode update. Check its current status before trying again.",
    );
  if (state.phase === "response")
    throw new TwitchShieldModeError(
      "failure",
      state.status === 401 || state.status === 403
        ? "Reconnect Twitch in Connections to authorize Shield Mode updates."
        : state.status === 429
          ? "Twitch rate limit reached. Wait before trying again."
          : "Twitch rejected the Shield Mode update.",
    );
  if (error instanceof TwitchShieldModeError) throw error;
  throw new TwitchShieldModeError(
    "failure",
    "Shield Mode could not be read or prepared. Check the Twitch connection and try again.",
  );
}
export function decodeShieldMode(value: unknown) {
  const invalid = () =>
    new TwitchShieldModeError(
      "failure",
      "Twitch returned an invalid Shield Mode status.",
    );
  if (
    !value ||
    typeof value !== "object" ||
    !("data" in value) ||
    !Array.isArray(value.data) ||
    value.data.length !== 1
  )
    throw invalid();
  const row: unknown = value.data[0];
  if (!row || typeof row !== "object") throw invalid();
  const field = (key: string) => {
    const v: unknown = Reflect.get(row, key);
    if (typeof v !== "string" || v.length > 100) throw invalid();
    for (let i = 0; i < v.length; i++)
      if (v.charCodeAt(i) < 32 || v.charCodeAt(i) === 127) throw invalid();
    return v;
  };
  const active: unknown = Reflect.get(row, "is_active");
  if (typeof active !== "boolean") throw invalid();
  const moderatorId = field("moderator_id"),
    moderatorLogin = field("moderator_login"),
    moderatorName = field("moderator_name"),
    lastActivatedAt = field("last_activated_at");
  const empty =
    !moderatorId && !moderatorLogin && !moderatorName && !lastActivatedAt;
  if (
    empty
      ? active
      : !/^[1-9][0-9]{0,99}$/.test(moderatorId) ||
        !moderatorLogin ||
        /\s/.test(moderatorLogin) ||
        !moderatorName ||
        !isProviderTimestamp(lastActivatedAt)
  )
    throw invalid();
  return {
    is_active: active,
    moderatorId,
    moderatorLogin,
    moderatorName,
    lastActivatedAt,
  };
}
export async function executeTwitchShield(
  account: AccountConnection,
  operation: TwitchShieldOperation,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
  prepare?: (plan: TwitchShieldModePlan) => Promise<void>,
): Promise<AutomationPlatformResult> {
  const update = operation.type === "shield-mode-update";
  if (update && !prepare)
    throw new TwitchShieldModeError(
      "failure",
      "Run Shield Mode updates as an automation.",
    );
  const manage = account.scopes.includes("moderator:manage:shield_mode");
  if (
    !manage &&
    (update || !account.scopes.includes("moderator:read:shield_mode"))
  )
    throw new TwitchShieldModeError(
      "failure",
      `Reconnect Twitch in Connections to grant moderator:${update ? "manage" : "read"}:shield_mode.`,
    );
  const query = new URLSearchParams({
    broadcaster_id: account.accountId!,
    moderator_id: account.accountId!,
  });
  const url = `https://api.twitch.tv/helix/moderation/shield_mode?${query}`;
  const status = decodeShieldMode(await request(url));
  check();
  if (!update) return status;
  const desired =
    operation.mode === "toggle" ? !status.is_active : operation.mode === "on";
  const plan: TwitchShieldModePlan = {
    kind: "twitch-shield-mode",
    account_id: account.accountId!,
    initial: status.is_active,
    desired,
    write_needed: status.is_active !== desired,
  };
  await prepare!({ ...plan });
  check();
  if (status.is_active === desired)
    return { acknowledged: false, changed: false };
  await request(url, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ is_active: desired }),
  });
  return { acknowledged: true, changed: true };
}
