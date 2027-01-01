import { OperationError } from "@stream3/workflows/errors";
import { randomBytes } from "node:crypto";
import {
  resolveTwitchRewardColor,
  type AccountConnection,
  type AutomationPlatformResult,
  type TwitchRewardColorOperation,
  type TwitchRewardColorPlan,
} from "@stream3/contracts";

import type { TwitchModerationDispatch } from "./twitch-shield.ts";
export class TwitchRewardColorError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
export function sampleTwitchRewardColor(
  bytes: Uint8Array = randomBytes(3),
): string {
  if (bytes.byteLength !== 3)
    throw new TwitchRewardColorError(
      "failure",
      "A random reward color could not be selected.",
    );
  return `#${Buffer.from(bytes).toString("hex").toUpperCase()}`;
}
export function rewardColorFailure(
  state: TwitchModerationDispatch,
  error: unknown,
): AutomationPlatformResult {
  if (state.phase === "response") {
    if (state.status === 200) return { acknowledged: true };
    if ([400, 401, 403, 404].includes(state.status))
      throw new TwitchRewardColorError(
        "failure",
        state.status === 401
          ? "Reconnect Twitch in Connections to authorize reward updates."
          : `Twitch rejected the reward color update (HTTP ${state.status}). Check the reward and application ownership before trying again.`,
      );
  }
  if (state.phase !== "idle")
    throw new TwitchRewardColorError(
      "unknown",
      "Twitch did not confirm the reward color update. Check the reward before trying again.",
    );
  if (error instanceof TwitchRewardColorError) throw error;
  throw new TwitchRewardColorError(
    "failure",
    "The reward color update could not be prepared. Check the color, reward, connection, and management permissions.",
  );
}
export async function executeTwitchRewardColor(
  account: AccountConnection,
  operation: TwitchRewardColorOperation,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
  prepare?: (plan: TwitchRewardColorPlan) => Promise<void>,
  sample: () => string = sampleTwitchRewardColor,
): Promise<AutomationPlatformResult> {
  if (!prepare)
    throw new TwitchRewardColorError(
      "failure",
      "Run reward color updates as an automation.",
    );
  if (
    !account.accountId ||
    !account.scopes.includes("channel:manage:redemptions")
  )
    throw new TwitchRewardColorError(
      "failure",
      "Reconnect Twitch in Connections to grant channel:manage:redemptions.",
    );
  if (!operation.rewardId || operation.rewardId.length > 512)
    throw new TwitchRewardColorError("failure", "Choose a valid reward ID.");
  check();
  const color = resolveTwitchRewardColor(
    operation.color.type === "hex" ? operation.color.value : sample(),
  );
  const plan: TwitchRewardColorPlan = {
    kind: "twitch-reward-color",
    account_id: account.accountId,
    reward_id: operation.rewardId,
    selection: operation.color.type,
    color,
  };
  await prepare({ ...plan });
  check();
  await request(
    `https://api.twitch.tv/helix/channel_points/custom_rewards?${new URLSearchParams({ broadcaster_id: plan.account_id, id: plan.reward_id })}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ background_color: plan.color }),
    },
  );
  return { acknowledged: true };
}
