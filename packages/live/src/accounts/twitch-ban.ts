import { OperationError } from "@stream3/workflows/errors";
import { randomUUID } from "node:crypto";
import { readTargetModerator } from "./twitch-restoration-observations.ts";
import {
  executeRestoringTimeout,
  type RestorationExecution,
} from "./twitch-restoration.ts";
import {
  normalizeTwitchUserLogin,
  twitchBanResult,
  type AccountConnection,
  type AutomationPlatformOperation,
  type AutomationPlatformResult,
  type TwitchBanPlan,
} from "@stream3/contracts";

import { decodeTwitchModerationTarget } from "./twitch-moderation-target.ts";
import type { TwitchModerationDispatch } from "./twitch-shield.ts";
export type TwitchBanOperation = Extract<
  AutomationPlatformOperation,
  { type: "moderate"; provider: "twitch" }
>;
export class TwitchBanError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
export function banFailure(
  state: TwitchModerationDispatch,
  plan: TwitchBanPlan | undefined,
  error: unknown,
): AutomationPlatformResult {
  if (state.phase === "response") {
    if (
      plan &&
      state.status ===
        (plan.action === "unban" || plan.action === "untimeout" ? 204 : 200)
    )
      return twitchBanResult(plan, true);
    if (state.status === 401)
      throw new TwitchBanError(
        "failure",
        "Reconnect Twitch in Connections to authorize moderation.",
      );
    if ([400, 403, 409, 429].includes(state.status)) {
      if (plan?.target_mode === "login") return twitchBanResult(plan, false);
      throw new TwitchBanError(
        "failure",
        "Twitch rejected this moderation request. Check the current ban or timeout before trying again.",
      );
    }
  }
  if (state.phase !== "idle")
    throw new TwitchBanError(
      "unknown",
      "Twitch did not confirm moderation. Check the current ban or timeout before trying again.",
    );
  if (error instanceof TwitchBanError) throw error;
  throw new TwitchBanError(
    "failure",
    "Moderation could not be prepared. Check the Twitch connection and target.",
  );
}
export async function executeTwitchBan(
  account: AccountConnection,
  operation: TwitchBanOperation,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
  capture: (plan: TwitchBanPlan) => void,
  prepare?: (plan: TwitchBanPlan) => Promise<void>,
  restoration?: RestorationExecution,
  beforeMutation?: (plan: TwitchBanPlan) => Promise<void>,
): Promise<AutomationPlatformResult> {
  if (
    operation.broadcasterId !== undefined &&
    operation.broadcasterId !== account.accountId
  )
    throw new TwitchBanError(
      "failure",
      "The reviewed Twitch broadcaster changed. Check the channel before resuming.",
    );
  if (
    (operation.userLogin !== undefined || operation.restoreModerator) &&
    !prepare
  )
    throw new TwitchBanError(
      "failure",
      "Run login-based moderation or moderator restoration as an automation.",
    );
  if (!account.scopes.includes("moderator:manage:banned_users"))
    throw new TwitchBanError(
      "failure",
      "Reconnect Twitch in Connections to grant moderator:manage:banned_users.",
    );
  if (operation.reason !== undefined && operation.reason.length > 500)
    throw new TwitchBanError(
      "failure",
      "Moderation reasons must be at most 500 characters.",
    );
  if (
    operation.action === "timeout" &&
    (!Number.isInteger(operation.duration) ||
      operation.duration! < 0 ||
      operation.duration! > 1209600)
  )
    throw new TwitchBanError("failure", "Timeout requires 0–1209600 seconds.");
  if (
    operation.restoreModerator &&
    (operation.action !== "timeout" || !operation.duration || !restoration)
  )
    throw new TwitchBanError(
      "failure",
      "Moderator restoration requires a finite timeout and an available restoration history.",
    );
  if (
    operation.restoreModerator &&
    !account.scopes.includes("channel:manage:moderators")
  )
    throw new TwitchBanError(
      "failure",
      "Reconnect Twitch in Connections to grant channel:manage:moderators.",
    );
  const common = {
    kind: "twitch-ban" as const,
    account_id: account.accountId!,
    action: operation.action,
    effective_duration:
      operation.action === "timeout" && operation.duration! > 0
        ? operation.duration!
        : null,
  };
  let plan: TwitchBanPlan;
  if (operation.userLogin !== undefined) {
    const login = normalizeTwitchUserLogin(operation.userLogin);
    if (!login)
      throw new TwitchBanError(
        "failure",
        "Enter a Twitch login using 1–25 letters, numbers, or underscores.",
      );
    const target = decodeTwitchModerationTarget(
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
      target_name: target.name,
    };
  } else {
    if (!operation.userId || !/^[1-9][0-9]{0,511}$/.test(operation.userId))
      throw new TwitchBanError(
        "failure",
        "Moderation requires a verified numeric provider user ID.",
      );
    plan = { ...common, target_mode: "id", target_id: operation.userId };
  }
  check();
  if (plan.target_id === account.accountId)
    throw new TwitchBanError(
      "failure",
      "You cannot moderate your own account.",
    );
  if (operation.restoreModerator) {
    const moderator = await readTargetModerator(
      request,
      plan.account_id,
      plan.target_id,
    );
    check();
    plan = {
      ...plan,
      restoration: moderator
        ? { requested: true, was_moderator: true, job_id: randomUUID() }
        : { requested: true, was_moderator: false },
    };
  }
  capture(structuredClone(plan));
  if (prepare) await prepare(structuredClone(plan));
  check();
  const removal =
    operation.action === "unban" || operation.action === "untimeout";
  const query = new URLSearchParams({
    broadcaster_id: account.accountId!,
    moderator_id: account.accountId!,
    ...(removal ? { user_id: plan.target_id } : {}),
  });
  const sendTimeout = () =>
    request(`https://api.twitch.tv/helix/moderation/bans?${query}`, {
      method: removal ? "DELETE" : "POST",
      headers: { "Content-Type": "application/json" },
      ...(!removal
        ? {
            body: JSON.stringify({
              data: {
                user_id: plan.target_id,
                reason: operation.reason ?? "",
                ...(plan.effective_duration !== null
                  ? { duration: plan.effective_duration }
                  : {}),
              },
            }),
          }
        : {}),
    });
  if (plan.restoration?.was_moderator)
    await executeRestoringTimeout(
      plan,
      sendTimeout,
      request,
      check,
      restoration!,
    );
  else {
    if (beforeMutation) await beforeMutation(plan);
    check();
    await sendTimeout();
  }
  return twitchBanResult(plan, true);
}
