import { OperationError } from "@stream3/workflows/errors";
import {
  rewardResource,
  rewardCounterPlanProvider,
  type RewardCounterResetOperation,
  type RewardCounterResetPlan,
} from "@stream3/contracts";

import type { RewardCounterHooks } from "./reward-counters.ts";
export class RewardCounterResetError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
  ) {
    super(outcome, message);
  }
}
export async function executeRewardCounterReset(
  accountId: string,
  operation: RewardCounterResetOperation,
  repo: Pick<RewardCounterHooks, "prepareReset" | "reset">,
  check: () => void,
  committing: () => void,
  prepare?: (plan: RewardCounterResetPlan) => Promise<void>,
): Promise<{ reset: true }> {
  if (!prepare)
    throw new RewardCounterResetError(
      "failure",
      "Run local reward counter resets as an automation.",
    );
  check();
  if ("accountId" in operation && operation.accountId !== accountId)
    throw new RewardCounterResetError(
      "failure",
      "Connect the selected Twitch broadcaster before resetting power-up counters.",
    );
  const resource = rewardResource(operation);
  const id =
    "powerUpId" in operation ? operation.powerUpId : operation.rewardId;
  const dimension =
    operation.type === "power-up-counter-reset" ||
    operation.type === "reward-counter-reset"
      ? "total"
      : "users";
  const plan = await repo.prepareReset(accountId, id, dimension, resource);
  check();
  if (
    plan.dimension !== dimension ||
    rewardCounterPlanProvider(plan) !== resource ||
    plan.account_id !== accountId ||
    plan.reward_id !== (operation.provider === "kick" ? id.toUpperCase() : id)
  )
    throw new RewardCounterResetError(
      "failure",
      "Counter reset identity changed.",
    );
  const saved = structuredClone(plan);
  await prepare(structuredClone(saved));
  check();
  committing();
  return repo.reset(saved, () => {
    check();
    return true;
  });
}
