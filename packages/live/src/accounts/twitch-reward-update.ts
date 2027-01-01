import { providerFailureDetail } from "@stream3/providers/accounts";
import { OperationError, RequestError } from "@stream3/workflows/errors";
import * as Schema from "effect/Schema";
import {
  resolveTwitchRewardText,
  resolveTwitchRewardCost,
  calculateTwitchRewardCost,
  TwitchRewardUpdatePlanSchema,
  type AccountConnection,
  type AutomationPlatformResult,
  type TwitchRewardUpdateOperation,
  type TwitchRewardUpdatePlan,
} from "@stream3/contracts";

import type { RewardBaselineHooks } from "./reward-baselines.ts";
import { projectTwitchRewardCost } from "./twitch-reward-cost.ts";
import type { TwitchModerationDispatch } from "./twitch-shield.ts";
export type TwitchRewardUpdateAdmission =
  | {
      kind: "automation";
      prepare?: (plan: TwitchRewardUpdatePlan) => Promise<void>;
      acknowledged?: () => boolean;
    }
  | { kind: "reserved-direct" };
export class TwitchRewardUpdateError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
export class TwitchRewardLocalResetError extends TwitchRewardUpdateError {}
const id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512));
const detailsSchema = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      id,
      broadcaster_id: id,
      title: Schema.String.check(Schema.isMaxLength(2000)),
      cost: Schema.Number.check(
        Schema.isInt(),
        Schema.isBetween({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
      ),
      is_enabled: Schema.Boolean,
    }),
  ).check(Schema.isMinLength(1), Schema.isMaxLength(1)),
});
export function rewardUpdateDetails(
  value: unknown,
  plan: TwitchRewardUpdatePlan,
): AutomationPlatformResult | undefined {
  if (plan.mode !== "legacy") return;
  try {
    const row = Schema.decodeUnknownSync(detailsSchema)(value).data[0]!;
    if (row.id !== plan.reward_id || row.broadcaster_id !== plan.account_id)
      return;
    return {
      reward_id: row.id,
      title: row.title.slice(0, 45),
      cost: row.cost,
      enabled: row.is_enabled,
      acknowledged: true,
      details_available: true,
    };
  } catch {
    return;
  }
}
export function rewardUpdateFailure(
  state: TwitchModerationDispatch,
  legacy: boolean,
  details: AutomationPlatformResult | undefined,
  error: unknown,
): AutomationPlatformResult {
  if (error instanceof TwitchRewardLocalResetError) throw error;
  if (state.phase === "response") {
    if (state.status === 200)
      return legacy
        ? (details ?? { acknowledged: true, details_available: false })
        : { acknowledged: true };
    if ([400, 401, 403, 404].includes(state.status))
      throw new TwitchRewardUpdateError(
        "failure",
        state.status === 401
          ? "Reconnect Twitch in Connections to authorize reward updates."
          : (providerFailureDetail(error) ??
              `Twitch rejected the reward update (HTTP ${state.status}). Check the reward, title uniqueness, and application ownership.`),
      );
  }
  if (state.phase !== "idle")
    throw new TwitchRewardUpdateError(
      "unknown",
      "Twitch did not confirm the reward update. Check the reward before trying again.",
    );
  if (error instanceof TwitchRewardUpdateError) throw error;
  if (error instanceof RequestError)
    throw new TwitchRewardUpdateError("failure", error.message);
  throw new TwitchRewardUpdateError(
    "failure",
    "The reward update could not be prepared. Check its values, baseline revision, and management permissions.",
  );
}
export async function executeTwitchRewardUpdate(
  account: AccountConnection,
  operation: TwitchRewardUpdateOperation,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
  clientId: string,
  baselines: Pick<RewardBaselineHooks, "get" | "restoreLocal"> | undefined,
  capture: (plan: TwitchRewardUpdatePlan) => void,
  admission: TwitchRewardUpdateAdmission,
): Promise<AutomationPlatformResult> {
  if (
    (admission.kind === "automation" && !admission.prepare) ||
    (admission.kind === "reserved-direct" && operation.type !== "reward-update")
  )
    throw new TwitchRewardUpdateError(
      "failure",
      "Run reward updates as an automation; existing reward updates also support the reserved audience control route.",
    );
  if (
    !account.accountId ||
    !account.scopes.includes("channel:manage:redemptions")
  )
    throw new TwitchRewardUpdateError(
      "failure",
      "Reconnect Twitch in Connections to grant channel:manage:redemptions.",
    );
  const rewardId = Schema.decodeUnknownSync(id)(operation.rewardId);
  const endpoint = `https://api.twitch.tv/helix/channel_points/custom_rewards?${new URLSearchParams({ broadcaster_id: account.accountId, id: rewardId })}`;
  const common = {
    kind: "twitch-reward-update",
    account_id: account.accountId,
    reward_id: rewardId,
  } as const;
  let plan: TwitchRewardUpdatePlan;
  check();
  if (operation.type === "reward-update") {
    plan = {
      ...common,
      mode: "legacy",
      title: resolveTwitchRewardText(operation.title, "title"),
      prompt: resolveTwitchRewardText(operation.prompt ?? "", "prompt"),
      cost: operation.cost,
      enabled: operation.enabled,
      paused: operation.paused,
    };
  } else if (operation.resolution.mode === "reset") {
    if (!baselines)
      throw new TwitchRewardUpdateError(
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
      throw new TwitchRewardUpdateError(
        "failure",
        "The baseline revision belongs to a different reward, account, or Twitch application.",
      );
    plan = {
      ...common,
      mode: "reset",
      baseline_id: baseline.id,
      revision: baseline.revision,
      settings: structuredClone(baseline.settings),
    };
    if (
      plan.settings.local &&
      (!baselines.restoreLocal ||
        admission.kind !== "automation" ||
        !admission.acknowledged)
    )
      throw new TwitchRewardUpdateError(
        "failure",
        "This host cannot safely restore local reward settings. Update the host before resetting this baseline.",
      );
  } else if (operation.resolution.mode === "settings") {
    if (operation.resolution.settings.local)
      throw new TwitchRewardUpdateError(
        "failure",
        "Edit local reward policies in Connections; full provider updates cannot replace them.",
      );
    plan = {
      ...common,
      mode: "settings",
      settings: structuredClone(operation.resolution.settings),
    };
  } else {
    const update = operation.resolution;
    const title = resolveTwitchRewardText(update.title, "title");
    const prompt = resolveTwitchRewardText(update.prompt, "prompt");
    const operand = resolveTwitchRewardCost(
      update.cost.value,
      update.cost.operator,
    );
    if (update.cost.operator === "set")
      plan = {
        ...common,
        mode: "update",
        title,
        prompt,
        cost: { operator: "set", desired: operand },
      };
    else {
      const initial = projectTwitchRewardCost(
        await request(`${endpoint}&only_manageable_rewards=true`),
        account.accountId,
        rewardId,
      );
      check();
      plan = {
        ...common,
        mode: "update",
        title,
        prompt,
        cost: {
          operator: update.cost.operator,
          initial_cost: initial,
          operand,
          desired: calculateTwitchRewardCost(
            initial,
            operand,
            update.cost.operator,
          ),
        },
      };
    }
  }
  plan = Schema.decodeUnknownSync(TwitchRewardUpdatePlanSchema)(plan);
  capture(structuredClone(plan));
  if (admission.kind === "automation")
    await admission.prepare!(structuredClone(plan));
  check();
  let body: object;
  switch (plan.mode) {
    case "legacy":
      body = {
        title: plan.title,
        prompt: plan.prompt,
        cost: plan.cost,
        is_enabled: plan.enabled,
        is_paused: plan.paused,
      };
      break;
    case "update":
      body = {
        title: plan.title,
        prompt: plan.prompt,
        cost: plan.cost.desired,
      };
      break;
    case "reset":
    case "settings": {
      const { local: _local, ...providerSettings } = plan.settings;
      body = providerSettings;
      break;
    }
  }
  let value: unknown;
  try {
    value = await request(endpoint, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch (error) {
    if (!(
      plan.mode === "reset" &&
      plan.settings.local &&
      admission.kind === "automation" &&
      admission.acknowledged?.()
    ))
      throw error;
  }
  if (plan.mode === "reset" && plan.settings.local) {
    try {
      await baselines!.restoreLocal!(
        {
          accountId: plan.account_id,
          clientId,
          rewardId: plan.reward_id,
          local: plan.settings.local,
        },
        () => {
          try {
            check();
            return true;
          } catch {
            return false;
          }
        },
      );
    } catch {
      throw new TwitchRewardLocalResetError(
        "failure",
        "Twitch accepted the provider reset, but local reward settings could not be restored. Inspect groups, counter persistence and reward policy before explicitly retrying; Twitch will not be retried automatically.",
      );
    }
  }
  return plan.mode === "legacy"
    ? (rewardUpdateDetails(value, plan) ?? {
        acknowledged: true,
        details_available: false,
      })
    : { acknowledged: true };
}
