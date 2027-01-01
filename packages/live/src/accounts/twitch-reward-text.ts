import { OperationError, RequestError } from "@stream3/workflows/errors";
import * as Schema from "effect/Schema";
import {
  resolveTwitchRewardText,
  type AccountConnection,
  type AutomationPlatformResult,
  type TwitchRewardTextOperation,
  type TwitchRewardTextPlan,
} from "@stream3/contracts";

import type { RewardBaselineHooks } from "./reward-baselines.ts";
import type { TwitchModerationDispatch } from "./twitch-shield.ts";
export class TwitchRewardTextError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
export function rewardTextFailure(
  state: TwitchModerationDispatch,
  error: unknown,
): AutomationPlatformResult {
  if (state.phase === "response") {
    if (state.status === 200) return { acknowledged: true };
    if ([400, 401, 403, 404].includes(state.status))
      throw new TwitchRewardTextError(
        "failure",
        state.status === 401
          ? "Reconnect Twitch in Connections to authorize reward text changes."
          : `Twitch rejected the reward text update (HTTP ${state.status}). Check the reward, title uniqueness, and application ownership.`,
      );
  }
  if (state.phase !== "idle")
    throw new TwitchRewardTextError(
      "unknown",
      "Twitch did not confirm the reward text update. Check the reward before trying again.",
    );
  if (error instanceof TwitchRewardTextError) throw error;
  if (error instanceof RequestError)
    throw new TwitchRewardTextError("failure", error.message);
  throw new TwitchRewardTextError(
    "failure",
    "The reward text update could not be prepared. Check the baseline revision, reward, and management permissions.",
  );
}
export async function executeTwitchRewardText(
  account: AccountConnection,
  operation: TwitchRewardTextOperation,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
  clientId: string,
  baselines: Pick<RewardBaselineHooks, "get"> | undefined,
  prepare?: (plan: TwitchRewardTextPlan) => Promise<void>,
): Promise<AutomationPlatformResult> {
  if (!prepare)
    throw new TwitchRewardTextError(
      "failure",
      "Run reward text updates as an automation.",
    );
  if (
    !account.accountId ||
    !account.scopes.includes("channel:manage:redemptions")
  )
    throw new TwitchRewardTextError(
      "failure",
      "Reconnect Twitch in Connections to grant channel:manage:redemptions.",
    );
  const rewardId = Schema.decodeUnknownSync(
    Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
  )(operation.rewardId);
  const action = operation.type === "reward-title" ? "title" : "prompt";
  const common = {
    kind: "twitch-reward-text",
    action,
    account_id: account.accountId,
    reward_id: rewardId,
  } as const;
  let plan: TwitchRewardTextPlan;
  check();
  if (operation.resolution.mode === "set")
    plan = {
      ...common,
      mode: "set",
      value: resolveTwitchRewardText(operation.resolution.value, action),
    };
  else {
    if (!baselines)
      throw new TwitchRewardTextError(
        "failure",
        "Reward baselines are unavailable on this host.",
      );
    const baseline = await baselines.get(
      operation.resolution.baselineId,
      operation.resolution.revision,
    );
    check();
    if (
      baseline.id !== operation.resolution.baselineId ||
      baseline.revision !== operation.resolution.revision ||
      baseline.accountId !== account.accountId ||
      baseline.clientId !== clientId ||
      baseline.rewardId !== rewardId
    )
      throw new TwitchRewardTextError(
        "failure",
        "The baseline revision belongs to a different reward, account, or Twitch application.",
      );
    plan = {
      ...common,
      mode: "reset",
      baseline_id: baseline.id,
      revision: baseline.revision,
      value: resolveTwitchRewardText(baseline.settings[action], action),
    };
  }
  await prepare({ ...plan });
  check();
  await request(
    `https://api.twitch.tv/helix/channel_points/custom_rewards?${new URLSearchParams({ broadcaster_id: plan.account_id, id: plan.reward_id })}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ [plan.action]: plan.value }),
    },
  );
  return { acknowledged: true };
}
