import { OperationError } from "@stream3/workflows/errors";
import type {
  AccountConnection,
  AutomationPlatformResult,
  TwitchRewardStateOperation,
  TwitchRewardStatePlan,
} from "@stream3/contracts";
import * as Schema from "effect/Schema";

import type { TwitchModerationDispatch } from "./twitch-shield.ts";
const id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512));
export class TwitchRewardStateError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
export function rewardStateFailure(
  state: TwitchModerationDispatch,
  error: unknown,
): AutomationPlatformResult {
  if (state.phase === "response") {
    if (state.status === 200) return { acknowledged: true };
    if ([400, 401, 403, 404].includes(state.status))
      throw new TwitchRewardStateError(
        "failure",
        state.status === 401
          ? "Reconnect Twitch in Connections to authorize reward updates."
          : `Twitch rejected the reward update (HTTP ${state.status}). Check the reward and application ownership before trying again.`,
      );
  }
  if (state.phase !== "idle")
    throw new TwitchRewardStateError(
      "unknown",
      "Twitch did not confirm the reward update. Check the reward before trying again.",
    );
  if (error instanceof TwitchRewardStateError) throw error;
  throw new TwitchRewardStateError(
    "failure",
    "The reward update could not be prepared. Check the reward, connection, and management permissions.",
  );
}
export function projectTwitchRewardState(
  payload: unknown,
  accountId: string,
  rewardId: string,
  action: "enabled" | "paused",
): boolean {
  const selected =
    action === "enabled"
      ? Schema.Struct({ id, broadcaster_id: id, is_enabled: Schema.Boolean })
      : Schema.Struct({ id, broadcaster_id: id, is_paused: Schema.Boolean });
  const { data } = Schema.decodeUnknownSync(
    Schema.Struct({
      data: Schema.Array(selected).check(
        Schema.isMinLength(1),
        Schema.isMaxLength(1),
      ),
    }),
  )(payload);
  const row = data[0]!;
  if (row.id !== rewardId || row.broadcaster_id !== accountId)
    throw new TwitchRewardStateError(
      "failure",
      "Twitch returned a different reward or channel.",
    );
  return "is_enabled" in row ? row.is_enabled : row.is_paused;
}
export async function executeTwitchRewardState(
  account: AccountConnection,
  operation: TwitchRewardStateOperation,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
  prepare?: (plan: TwitchRewardStatePlan) => Promise<void>,
): Promise<AutomationPlatformResult> {
  if (!prepare)
    throw new TwitchRewardStateError(
      "failure",
      "Run reward state updates as an automation.",
    );
  if (
    !account.accountId ||
    !account.scopes.includes("channel:manage:redemptions")
  )
    throw new TwitchRewardStateError(
      "failure",
      "Reconnect Twitch in Connections to grant channel:manage:redemptions.",
    );
  const accountId = account.accountId;
  const rewardId = Schema.decodeUnknownSync(id)(operation.rewardId);
  const action = operation.type === "reward-enabled" ? "enabled" : "paused";
  const endpoint = `https://api.twitch.tv/helix/channel_points/custom_rewards?${new URLSearchParams({ broadcaster_id: accountId, id: rewardId })}`;
  let plan: TwitchRewardStatePlan;
  if (operation.state === "toggle") {
    check();
    const initial = projectTwitchRewardState(
      await request(`${endpoint}&only_manageable_rewards=true`),
      accountId,
      rewardId,
      action,
    );
    check();
    plan = {
      kind: "twitch-reward-state",
      action,
      account_id: accountId,
      reward_id: rewardId,
      selection: "toggle",
      initial,
      desired: !initial,
    };
  } else {
    let desired: boolean;
    switch (operation.state) {
      case "enabled":
      case "paused":
        desired = true;
        break;
      case "disabled":
      case "unpaused":
        desired = false;
        break;
    }
    plan = {
      kind: "twitch-reward-state",
      action,
      account_id: accountId,
      reward_id: rewardId,
      selection: "explicit",
      desired,
    };
  }
  await prepare({ ...plan });
  check();
  await request(endpoint, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      [action === "enabled" ? "is_enabled" : "is_paused"]: plan.desired,
    }),
  });
  return { acknowledged: true };
}
