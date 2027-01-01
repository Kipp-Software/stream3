import { providerFailureDetail } from "@stream3/providers/accounts";
import * as Schema from "effect/Schema";
import {
  TwitchRewardManagementPlanSchema,
  TwitchRewardBaselineSettingsSchema,
  resolveTwitchRewardText,
  twitchRewardCreateSettings,
  type AccountConnection,
  type AutomationPlatformOperation,
  type AutomationPlatformResult,
  type TwitchRewardManagementPlan,
} from "@stream3/contracts";
import { OperationError } from "@stream3/workflows/errors";
import { projectTwitchRewardBaseline } from "./twitch-reward-baselines.ts";
import type { TwitchModerationDispatch } from "./twitch-shield.ts";

export type TwitchRewardManagementOperation = Extract<
  AutomationPlatformOperation,
  { type: "reward-create" | "reward-delete" | "reward-duplicate" }
> & { provider: "twitch" };
export class TwitchRewardManagementError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
export type RewardManagementExecution = {
  phase: "preparing" | "delete" | "create" | "restore" | "complete";
  dispatch: TwitchModerationDispatch;
  plan?: TwitchRewardManagementPlan;
  createdId?: string;
  confirmedDetails?: AutomationPlatformResult;
  result?: AutomationPlatformResult;
};
export const rewardManagementExecution = (): RewardManagementExecution => ({
  phase: "preparing",
  dispatch: { phase: "idle" },
});
export function observeRewardManagementDispatch(
  execution: RewardManagementExecution,
  dispatch: TwitchModerationDispatch,
) {
  execution.dispatch = dispatch;
}
function requireStatus(
  execution: RewardManagementExecution,
  status: 200 | 204,
) {
  if (
    execution.dispatch.phase !== "response" ||
    execution.dispatch.status !== status
  )
    throw new TwitchRewardManagementError(
      "unknown",
      "Twitch did not return the required acknowledgement status. Inspect current rewards before explicitly retrying.",
    );
}
const id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512));
const created = Schema.Struct({
  data: Schema.Array(Schema.Struct({ id, broadcaster_id: id })).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(1),
  ),
});
const details = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      id,
      broadcaster_id: id,
      title: TwitchRewardBaselineSettingsSchema.fields.title,
      cost: TwitchRewardBaselineSettingsSchema.fields.cost,
      is_enabled: Schema.Boolean,
    }),
  ).check(Schema.isMinLength(1), Schema.isMaxLength(1)),
});
function responseDetails(
  value: unknown,
  accountId: string,
  rewardId: string,
): AutomationPlatformResult | undefined {
  try {
    const row = Schema.decodeUnknownSync(details)(value).data[0]!;
    if (row.id !== rewardId || row.broadcaster_id !== accountId) return;
    return { title: row.title, cost: row.cost, enabled: row.is_enabled };
  } catch {
    return;
  }
}

const acknowledged = (
  rewardId?: string,
  confirmed?: AutomationPlatformResult,
): AutomationPlatformResult => ({
  acknowledged: true,
  details_available: confirmed !== undefined,
  ...(rewardId ? { reward_id: rewardId } : {}),
  ...confirmed,
});

export function rewardManagementFailure(
  execution: RewardManagementExecution,
  error?: unknown,
): AutomationPlatformResult {
  if (execution.result) return execution.result;
  const state = execution.dispatch;
  const accepted =
    state.phase === "response" &&
    state.status === (execution.phase === "delete" ? 204 : 200);
  if (accepted && execution.phase === "delete")
    return { acknowledged: true, details_available: false };
  if (
    accepted &&
    execution.phase === "restore" &&
    execution.plan?.kind === "twitch-reward-duplicate"
  )
    return acknowledged(execution.createdId, execution.confirmedDetails);
  if (
    accepted &&
    execution.phase === "create" &&
    execution.plan &&
    execution.plan.kind !== "twitch-reward-delete" &&
    !execution.plan.settings.is_paused
  )
    return acknowledged(execution.createdId, execution.confirmedDetails);
  if (execution.createdId || (accepted && execution.phase === "create"))
    throw new TwitchRewardManagementError(
      "unknown",
      `Twitch accepted the new reward${execution.createdId ? ` (${execution.createdId})` : " but its ID was unavailable"}. The requested paused state was not confirmed. Inspect the reward before another action; creation will not be repeated automatically.`,
    );
  if (error instanceof TwitchRewardManagementError) throw error;
  if (
    execution.phase !== "preparing" &&
    state.phase !== "idle" &&
    !(state.phase === "response" && [400, 401, 403, 404].includes(state.status))
  )
    throw new TwitchRewardManagementError(
      "unknown",
      "Twitch did not confirm the reward change. Inspect current rewards before explicitly retrying.",
    );
  throw new TwitchRewardManagementError(
    "failure",
    state.phase === "response" && [400, 401, 403, 404].includes(state.status)
      ? (providerFailureDetail(error) ??
          `Twitch rejected the reward request (HTTP ${state.status}). Check management permissions, reward ownership and a unique title.`)
      : "Could not prepare the reward change. Check the account, reward settings and management permission.",
  );
}

export async function executeTwitchRewardManagement(
  account: AccountConnection,
  operation: TwitchRewardManagementOperation,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
  prepare:
    | ((plan: TwitchRewardManagementPlan) => Promise<void>)
    | { kind: "reserved-direct" }
    | undefined,
  execution: RewardManagementExecution,
): Promise<AutomationPlatformResult> {
  if (
    !prepare ||
    (typeof prepare !== "function" && operation.type !== "reward-create")
  )
    throw new TwitchRewardManagementError(
      "failure",
      "Run reward management through an automation with durable preparation; reward creation also supports reserved audience controls.",
    );
  if (
    account.provider !== "twitch" ||
    !account.accountId ||
    !account.scopes.includes("channel:manage:redemptions")
  )
    throw new TwitchRewardManagementError(
      "failure",
      "Reconnect Twitch to grant channel:manage:redemptions.",
    );
  check();
  const endpoint = (rewardId?: string) =>
    `https://api.twitch.tv/helix/channel_points/custom_rewards?${new URLSearchParams({ broadcaster_id: account.accountId!, ...(rewardId ? { id: rewardId } : {}) })}`;
  let plan: TwitchRewardManagementPlan;
  if (operation.type === "reward-delete") {
    Schema.decodeUnknownSync(id)(operation.rewardId);
    plan = {
      kind: "twitch-reward-delete",
      account_id: account.accountId,
      reward_id: operation.rewardId,
    };
  } else if (operation.type === "reward-create") {
    plan = {
      kind: "twitch-reward-create",
      account_id: account.accountId,
      settings: twitchRewardCreateSettings({
        ...operation,
        title: resolveTwitchRewardText(operation.title, "title"),
        prompt: resolveTwitchRewardText(operation.prompt ?? "", "prompt"),
      }),
    };
  } else {
    Schema.decodeUnknownSync(id)(operation.rewardId);
    const title = resolveTwitchRewardText(operation.title, "title");
    const settings = projectTwitchRewardBaseline(
      await request(endpoint(operation.rewardId)),
      account.accountId,
      operation.rewardId,
    );
    check();
    plan = {
      kind: "twitch-reward-duplicate",
      account_id: account.accountId,
      reward_id: operation.rewardId,
      title,
      settings: { ...settings, title },
    };
  }
  plan = Schema.decodeUnknownSync(TwitchRewardManagementPlanSchema)(plan);
  execution.plan = structuredClone(plan);
  if (typeof prepare === "function") await prepare(structuredClone(plan));
  check();
  execution.dispatch = { phase: "idle" };
  if (plan.kind === "twitch-reward-delete") {
    execution.phase = "delete";
    await request(endpoint(plan.reward_id), { method: "DELETE" });
    requireStatus(execution, 204);
    execution.result = { acknowledged: true, details_available: false };
  } else {
    execution.phase = "create";
    const { local: _local, is_paused, ...body } = plan.settings;
    const result = await request(endpoint(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...body,
        ...(is_paused ? { is_enabled: false } : {}),
      }),
    });
    requireStatus(execution, 200);
    try {
      const row = Schema.decodeUnknownSync(created)(result).data[0]!;
      if (
        row.broadcaster_id === account.accountId &&
        (plan.kind !== "twitch-reward-duplicate" || row.id !== plan.reward_id)
      )
        execution.createdId = row.id;
    } catch {}
    if (execution.createdId)
      execution.confirmedDetails = responseDetails(
        result,
        account.accountId,
        execution.createdId,
      );
    if (is_paused) {
      if (!execution.createdId)
        throw new TwitchRewardManagementError(
          "unknown",
          "Twitch accepted the new disabled reward, but did not return its exact ID. Inspect rewards before restoring its paused state.",
        );
      check();
      execution.phase = "restore";
      execution.dispatch = { phase: "idle" };
      execution.confirmedDetails = undefined;
      const restored = await request(endpoint(execution.createdId), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          is_enabled: plan.settings.is_enabled,
          is_paused: true,
        }),
      });
      requireStatus(execution, 200);
      execution.confirmedDetails = responseDetails(
        restored,
        account.accountId,
        execution.createdId,
      );
    }
    execution.result = acknowledged(
      execution.createdId,
      execution.confirmedDetails,
    );
  }
  execution.phase = "complete";
  return execution.result;
}
