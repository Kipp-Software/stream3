import { OperationError } from "@stream3/workflows/errors";
import {
  resolveTwitchRewardCost,
  calculateTwitchRewardCost,
  type AccountConnection,
  type AutomationPlatformResult,
  type TwitchRewardCostOperation,
  type TwitchRewardCostPlan,
} from "@stream3/contracts";
import * as Schema from "effect/Schema";

import type { TwitchModerationDispatch } from "./twitch-shield.ts";
const id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512));
const cost = Schema.Number.check(
  Schema.isInt(),
  Schema.isGreaterThanOrEqualTo(1),
  Schema.isLessThanOrEqualTo(Number.MAX_SAFE_INTEGER),
);
export class TwitchRewardCostError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
export function rewardCostFailure(
  state: TwitchModerationDispatch,
  error: unknown,
): AutomationPlatformResult {
  if (state.phase === "response") {
    if (state.status === 200) return { acknowledged: true };
    if ([400, 401, 403, 404].includes(state.status))
      throw new TwitchRewardCostError(
        "failure",
        state.status === 401
          ? "Reconnect Twitch in Connections to authorize reward updates."
          : `Twitch rejected the reward cost update (HTTP ${state.status}). Check the reward and application ownership before trying again.`,
      );
  }
  if (state.phase !== "idle")
    throw new TwitchRewardCostError(
      "unknown",
      "Twitch did not confirm the reward cost update. Check the reward before trying again.",
    );
  if (error instanceof TwitchRewardCostError) throw error;
  throw new TwitchRewardCostError(
    "failure",
    "The reward cost update could not be prepared. Check the value, reward, connection, and management permissions.",
  );
}

export function projectTwitchRewardCost(
  payload: unknown,
  accountId: string,
  rewardId: string,
): number {
  const { data } = Schema.decodeUnknownSync(
    Schema.Struct({
      data: Schema.Array(Schema.Struct({ id, broadcaster_id: id, cost })).check(
        Schema.isMinLength(1),
        Schema.isMaxLength(1),
      ),
    }),
  )(payload);
  const row = data[0]!;
  if (row.id !== rewardId || row.broadcaster_id !== accountId)
    throw new TwitchRewardCostError(
      "failure",
      "Twitch returned a different reward or channel.",
    );
  return row.cost;
}
export async function executeTwitchRewardCost(
  account: AccountConnection,
  operation: TwitchRewardCostOperation,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
  prepare?: (plan: TwitchRewardCostPlan) => Promise<void>,
): Promise<AutomationPlatformResult> {
  if (!prepare)
    throw new TwitchRewardCostError(
      "failure",
      "Run reward cost updates as an automation.",
    );
  if (
    !account.accountId ||
    !account.scopes.includes("channel:manage:redemptions")
  )
    throw new TwitchRewardCostError(
      "failure",
      "Reconnect Twitch in Connections to grant channel:manage:redemptions.",
    );
  const accountId = account.accountId;
  const rewardId = Schema.decodeUnknownSync(id)(operation.rewardId);
  const operand = resolveTwitchRewardCost(operation.cost, operation.operator);
  const endpoint = `https://api.twitch.tv/helix/channel_points/custom_rewards?${new URLSearchParams({ broadcaster_id: accountId, id: rewardId })}`;
  const common = {
    kind: "twitch-reward-cost",
    account_id: accountId,
    reward_id: rewardId,
  } as const;
  let plan: TwitchRewardCostPlan;
  check();
  if (operation.operator === "set")
    plan = { ...common, operator: "set", desired: operand };
  else {
    const initial = projectTwitchRewardCost(
      await request(`${endpoint}&only_manageable_rewards=true`),
      accountId,
      rewardId,
    );
    check();
    plan = {
      ...common,
      operator: operation.operator,
      initial_cost: initial,
      operand,
      desired: calculateTwitchRewardCost(initial, operand, operation.operator),
    };
  }
  await prepare({ ...plan });
  check();
  await request(endpoint, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cost: plan.desired }),
  });
  return { acknowledged: true };
}
