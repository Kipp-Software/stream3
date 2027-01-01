import { OperationError } from "@stream3/workflows/errors";
import * as Schema from "effect/Schema";
import {
  TwitchRewardConfigurePlanSchema,
  type AccountConnection,
  type AutomationMutationProgress,
  type AutomationPlatformResult,
  type TwitchRewardConfigureOperation,
  type TwitchRewardConfigurePlan,
} from "@stream3/contracts";

import {
  executeRewardBatch,
  type RewardBatchExecution,
} from "./reward-batch.ts";
import type { TwitchModerationDispatch } from "./twitch-shield.ts";
export class TwitchRewardConfigureError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
    readonly progress?: AutomationMutationProgress,
  ) {
    super(outcome, message);
  }
}
const id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512));
const manageableSchema = Schema.Struct({
  data: Schema.Array(Schema.Struct({ id, broadcaster_id: id })).check(
    Schema.isMaxLength(50),
  ),
});
export async function executeTwitchRewardConfigure(
  account: AccountConnection,
  operation: TwitchRewardConfigureOperation,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
  dispatch: () => TwitchModerationDispatch,
  resetDispatch: () => void,
  execution: RewardBatchExecution,
  prepare?: (plan: TwitchRewardConfigurePlan) => Promise<void>,
): Promise<AutomationPlatformResult> {
  if (!prepare)
    throw new TwitchRewardConfigureError(
      "failure",
      "Run reward configuration as an automation.",
    );
  if (
    !account.accountId ||
    !account.scopes.includes("channel:manage:redemptions")
  )
    throw new TwitchRewardConfigureError(
      "failure",
      "Reconnect Twitch in Connections to grant channel:manage:redemptions.",
    );
  check();
  const targets = operation.configured.map((entry) => ({
    reward_id: entry.rewardId,
    ...(entry.enabled === undefined ? {} : { enabled: entry.enabled }),
    ...(entry.paused === undefined ? {} : { paused: entry.paused }),
  }));
  const configured = new Set(targets.map((target) => target.reward_id));
  if (configured.size !== targets.length)
    throw new TwitchRewardConfigureError(
      "failure",
      "Configured reward IDs must be unique.",
    );
  if (operation.disableUnconfigured) {
    const rows = Schema.decodeUnknownSync(manageableSchema)(
      await request(
        `https://api.twitch.tv/helix/channel_points/custom_rewards?${new URLSearchParams({ broadcaster_id: account.accountId, only_manageable_rewards: "true" })}`,
      ),
    ).data;
    check();
    const observed = new Set<string>();
    for (const row of rows) {
      if (row.broadcaster_id !== account.accountId || observed.has(row.id))
        throw new TwitchRewardConfigureError(
          "failure",
          "Twitch returned inconsistent manageable reward identities.",
        );
      observed.add(row.id);
    }
    if (targets.some((target) => !observed.has(target.reward_id)))
      throw new TwitchRewardConfigureError(
        "failure",
        "A configured reward is missing from the manageable rewards. Refresh the configuration before retrying.",
      );
    for (const reward_id of observed)
      if (!configured.has(reward_id))
        targets.push({ reward_id, enabled: false });
  }
  if (targets.length === 0)
    throw new TwitchRewardConfigureError(
      "failure",
      "No rewards were selected for configuration.",
    );
  targets.sort((a, b) =>
    a.reward_id < b.reward_id ? -1 : a.reward_id > b.reward_id ? 1 : 0,
  );
  const plan = Schema.decodeUnknownSync(TwitchRewardConfigurePlanSchema)({
    kind: "twitch-reward-configure",
    account_id: account.accountId,
    disable_unconfigured: operation.disableUnconfigured,
    targets,
  });
  execution.progress.selected_count = plan.targets.length;
  execution.progress.unattempted_count = plan.targets.length;
  await prepare(structuredClone(plan));
  check();
  return executeRewardBatch(
    plan.targets.map((target) => ({
      reward_id: target.reward_id,
      patch: {
        ...(target.enabled === undefined ? {} : { is_enabled: target.enabled }),
        ...(target.paused === undefined ? {} : { is_paused: target.paused }),
      },
    })),
    request,
    check,
    dispatch,
    resetDispatch,
    execution,
    TwitchRewardConfigureError,
    (rewardId) =>
      `https://api.twitch.tv/helix/channel_points/custom_rewards?${new URLSearchParams({ broadcaster_id: plan.account_id, id: rewardId })}`,
  );
}
