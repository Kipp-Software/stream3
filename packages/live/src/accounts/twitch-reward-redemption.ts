import { OperationError } from "@stream3/workflows/errors";
import * as Schema from "effect/Schema";
import type {
  AccountConnection,
  AutomationPlatformResult,
  TwitchRewardRedemptionOperation,
  TwitchRewardRedemptionPlan,
} from "@stream3/contracts";

import type { TwitchModerationDispatch } from "./twitch-shield.ts";
export type TwitchRewardRedemptionAdmission =
  | {
      kind: "automation";
      prepare?: (plan: TwitchRewardRedemptionPlan) => Promise<void>;
    }
  | { kind: "reserved-direct" };
export class TwitchRewardRedemptionError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
const id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512));
const response = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      id,
      broadcaster_id: Schema.String.check(
        Schema.isPattern(/^[1-9][0-9]{0,99}$/),
      ),
      reward: Schema.Struct({ id }),
      status: Schema.Literals(["FULFILLED", "CANCELED"]),
    }),
  ).check(Schema.isMinLength(1), Schema.isMaxLength(1)),
});
export function rewardRedemptionDetails(
  value: unknown,
  plan: TwitchRewardRedemptionPlan,
): AutomationPlatformResult | undefined {
  try {
    const row = Schema.decodeUnknownSync(response)(value).data[0]!;
    if (
      row.broadcaster_id !== plan.account_id ||
      row.id !== plan.redemption_id ||
      row.reward.id !== plan.reward_id ||
      row.status !== plan.status.toUpperCase()
    )
      return;
    return {
      redemption_id: row.id,
      reward_id: row.reward.id,
      status: plan.status,
      acknowledged: true,
      details_available: true,
    };
  } catch {
    return;
  }
}
export function rewardRedemptionFailure(
  state: TwitchModerationDispatch,
  details: AutomationPlatformResult | undefined,
  error: unknown,
): AutomationPlatformResult {
  if (state.phase === "response") {
    if (state.status === 200)
      return details ?? { acknowledged: true, details_available: false };
    if ([400, 401, 403, 404].includes(state.status))
      throw new TwitchRewardRedemptionError(
        "failure",
        state.status === 401
          ? "Reconnect Twitch in Connections to authorize redemption updates."
          : `Twitch rejected the redemption update (HTTP ${state.status}). Check application ownership and that the redemption is still unfulfilled.`,
      );
  }
  if (state.phase !== "idle")
    throw new TwitchRewardRedemptionError(
      "unknown",
      "Twitch did not confirm the redemption update. Check the redemption before trying again.",
    );
  if (error instanceof TwitchRewardRedemptionError) throw error;
  throw new TwitchRewardRedemptionError(
    "failure",
    "The redemption update could not be prepared. Check the selected reward, redemption, connection, and management permissions.",
  );
}
export async function executeTwitchRewardRedemption(
  account: AccountConnection,
  operation: TwitchRewardRedemptionOperation,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
  capture: (plan: TwitchRewardRedemptionPlan) => void,
  admission: TwitchRewardRedemptionAdmission,
): Promise<AutomationPlatformResult> {
  if (admission.kind === "automation" && !admission.prepare)
    throw new TwitchRewardRedemptionError(
      "failure",
      "Run redemption updates as an automation or through the reserved audience control route.",
    );
  if (
    !account.accountId ||
    !/^[1-9][0-9]{0,99}$/.test(account.accountId) ||
    !account.scopes.includes("channel:manage:redemptions")
  )
    throw new TwitchRewardRedemptionError(
      "failure",
      "Reconnect Twitch in Connections to grant channel:manage:redemptions.",
    );
  const plan: TwitchRewardRedemptionPlan = {
    kind: "twitch-reward-redemption",
    account_id: account.accountId,
    reward_id: Schema.decodeUnknownSync(id)(operation.rewardId),
    redemption_id: Schema.decodeUnknownSync(id)(operation.redemptionId),
    status: operation.status,
  };
  check();
  capture({ ...plan });
  if (admission.kind === "automation") await admission.prepare!({ ...plan });
  check();
  const value = await request(
    `https://api.twitch.tv/helix/channel_points/custom_rewards/redemptions?${new URLSearchParams({ broadcaster_id: plan.account_id, reward_id: plan.reward_id, id: plan.redemption_id })}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: plan.status.toUpperCase() }),
    },
  );
  return (
    rewardRedemptionDetails(value, plan) ?? {
      acknowledged: true,
      details_available: false,
    }
  );
}
