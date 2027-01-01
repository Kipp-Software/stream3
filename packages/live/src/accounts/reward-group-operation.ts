import { powerUpPath, loadPowerUps } from "./twitch-custom-power-ups.ts";
import {
  decodeKickRewardProfiles,
  kickRewardsRoot,
} from "./kick-reward-profile.ts";
import { OperationError } from "@stream3/workflows/errors";
import * as Schema from "effect/Schema";
import {
  twitchCustomPowerUpManageScope,
  rewardResource,
  RewardGroupPlanSchema,
  type AccountConnection,
  type AutomationMutationProgress,
  type AutomationPlatformResult,
  type RewardGroupOperation,
  type RewardGroupPlan,
} from "@stream3/contracts";

import type { RewardGroupHooks } from "./reward-groups.ts";
import type { TwitchModerationDispatch } from "./twitch-shield.ts";
export class RewardGroupError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
    readonly progress?: AutomationMutationProgress,
  ) {
    super(outcome, message);
  }
}
import {
  executeRewardBatch,
  type RewardBatchExecution,
} from "./reward-batch.ts";
const id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512));
function states(
  payload: unknown,
  accountId: string,
  action: "enabled" | "paused",
): Map<string, boolean> {
  const rowSchema =
    action === "enabled"
      ? Schema.Struct({ id, broadcaster_id: id, is_enabled: Schema.Boolean })
      : Schema.Struct({ id, broadcaster_id: id, is_paused: Schema.Boolean });
  const rows = Schema.decodeUnknownSync(
    Schema.Struct({
      data: Schema.Array(rowSchema).check(Schema.isMaxLength(50)),
    }),
  )(payload).data;
  const result = new Map<string, boolean>();
  for (const row of rows) {
    if (row.broadcaster_id !== accountId || result.has(row.id))
      throw new RewardGroupError(
        "failure",
        "Twitch returned inconsistent reward identities.",
      );
    result.set(row.id, "is_enabled" in row ? row.is_enabled : row.is_paused);
  }
  return result;
}
export async function executeRewardGroup(
  account: AccountConnection,
  operation: RewardGroupOperation,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
  dispatch: () => TwitchModerationDispatch,
  resetDispatch: () => void,
  clientId: string,
  groups: Pick<RewardGroupHooks, "get" | "find"> | undefined,
  execution: RewardBatchExecution,
  prepare?: (plan: RewardGroupPlan) => Promise<void>,
): Promise<AutomationPlatformResult> {
  const resource = rewardResource(operation);
  const powerUp = resource === "twitch-power-up";
  if (!prepare)
    throw new RewardGroupError(
      "failure",
      "Run reward group changes as an automation.",
    );
  if (
    account.provider !== operation.provider ||
    ("accountId" in operation && operation.accountId !== account.accountId) ||
    !account.accountId ||
    !account.scopes.includes(
      operation.provider === "kick"
        ? "channel:rewards:write"
        : powerUp
          ? twitchCustomPowerUpManageScope
          : "channel:manage:redemptions",
    )
  )
    throw new RewardGroupError(
      "failure",
      "Reconnect the selected provider in Connections to grant reward management access.",
    );
  if (!groups)
    throw new RewardGroupError(
      "failure",
      "Reward groups are unavailable on this host.",
    );
  check();
  const group =
    operation.group.type === "id"
      ? await groups.get(operation.group.id)
      : await groups.find(
          account.accountId,
          clientId,
          operation.group.name,
          resource,
        );
  check();
  if (
    group.provider !== resource ||
    group.accountId !== account.accountId ||
    group.clientId !== clientId ||
    (operation.group.type === "id"
      ? group.id !== operation.group.id
      : group.name !== operation.group.name)
  )
    throw new RewardGroupError(
      "failure",
      "The reward group belongs to a different account or application.",
    );
  if (group.rewardIds.length === 0)
    throw new RewardGroupError(
      "failure",
      "The reward group is empty. Add a reward before running this action.",
    );
  const action =
    operation.type === "reward-group-enabled" ||
    operation.type === "power-up-group-enabled"
      ? "enabled"
      : "paused";
  const base = {
    kind:
      operation.provider === "kick"
        ? "kick-reward-group"
        : powerUp
          ? "twitch-power-up-group"
          : "twitch-reward-group",
    group_id: group.id,
    group_name: group.name,
    revision: group.revision,
    account_id: account.accountId,
    client_id: clientId,
    action,
  } as const;
  let plan: RewardGroupPlan;
  // Preflight every member before a write, including explicit state changes.
  const powerUpStates = powerUp
    ? new Map(
        (await loadPowerUps(account.accountId, request, check, true)).map(
          (row) => [
            row.id,
            action === "enabled" ? row.is_enabled : row.is_paused,
          ],
        ),
      )
    : undefined;
  if (powerUpStates && group.rewardIds.some((id) => !powerUpStates.has(id)))
    throw new RewardGroupError(
      "failure",
      "Some power-ups are missing or belong to another Twitch application. Refresh group membership.",
    );
  if (operation.state === "toggle") {
    const observed =
      powerUpStates ??
      (operation.provider === "kick"
        ? new Map(
            decodeKickRewardProfiles(await request(kickRewardsRoot)).map(
              (row) => [
                row.reward_id.toUpperCase(),
                action === "enabled" ? row.enabled : row.paused,
              ],
            ),
          )
        : states(
            await request(
              `https://api.twitch.tv/helix/channel_points/custom_rewards?${new URLSearchParams({ broadcaster_id: account.accountId, only_manageable_rewards: "true" })}`,
            ),
            account.accountId,
            action,
          ));
    check();
    plan = {
      ...base,
      selection: "toggle",
      targets: group.rewardIds.map((reward_id) => {
        const initial = observed.get(reward_id);
        if (initial === undefined)
          throw new RewardGroupError(
            "failure",
            "A group member is missing from the returned rewards. Refresh membership before retrying.",
          );
        return { reward_id, initial, desired: !initial };
      }),
    };
  } else
    plan = {
      ...base,
      selection: "explicit",
      targets: group.rewardIds.map((reward_id) => ({
        reward_id,
        desired: operation.state === "enabled" || operation.state === "paused",
      })),
    };
  plan = Schema.decodeUnknownSync(RewardGroupPlanSchema)(plan);
  execution.progress.selected_count = plan.targets.length;
  execution.progress.unattempted_count = plan.targets.length;
  await prepare(structuredClone(plan));
  check();
  return executeRewardBatch(
    plan.targets.map((target) => ({
      reward_id: target.reward_id,
      patch:
        plan.action === "enabled"
          ? { is_enabled: target.desired }
          : { is_paused: target.desired },
    })),
    request,
    check,
    dispatch,
    resetDispatch,
    execution,
    RewardGroupError,
    (rewardId) =>
      operation.provider === "kick"
        ? `${kickRewardsRoot}/${encodeURIComponent(rewardId)}`
        : `https://api.twitch.tv${powerUp ? powerUpPath : "/helix/channel_points/custom_rewards"}?${new URLSearchParams({ broadcaster_id: plan.account_id, id: rewardId })}`,
  );
}
