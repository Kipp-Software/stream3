import type {
  AutomationMutationProgress,
  AutomationPlatformResult,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";
import type { TwitchModerationDispatch } from "./twitch-shield.ts";
export type RewardBatchErrorConstructor = new (
  outcome: "failure" | "unknown",
  message: string,
  progress?: AutomationMutationProgress,
) => RequestError & { readonly progress?: AutomationMutationProgress };
export type RewardBatchExecution = {
  progress: {
    -readonly [
      K in keyof AutomationMutationProgress
    ]: AutomationMutationProgress[K];
  };
  completed: boolean;
};
export function rewardBatchExecution(): RewardBatchExecution {
  return {
    completed: false,
    progress: {
      selected_count: 0,
      acknowledged_count: 0,
      rejected_count: 0,
      uncertain_count: 0,
      unattempted_count: 0,
    },
  };
}
export function observeRewardBatchDispatch(
  execution: RewardBatchExecution,
  state: TwitchModerationDispatch,
): void {
  const progress = execution.progress;
  if (state.phase === "dispatched") {
    progress.unattempted_count--;
    progress.uncertain_count = 1;
  } else if (state.phase === "response" && progress.uncertain_count === 1) {
    if (state.status === 200) {
      progress.uncertain_count = 0;
      progress.acknowledged_count++;
      execution.completed =
        progress.acknowledged_count === progress.selected_count;
    } else if ([400, 401, 403, 404].includes(state.status)) {
      progress.uncertain_count = 0;
      progress.rejected_count++;
    }
  }
}
export function rewardBatchResult(
  execution: RewardBatchExecution,
): AutomationPlatformResult {
  return {
    acknowledged: true,
    selected_count: execution.progress.selected_count,
    acknowledged_count: execution.progress.acknowledged_count,
  };
}
export function rewardBatchFailure(
  execution: RewardBatchExecution,
  error: unknown,
  ErrorType: RewardBatchErrorConstructor,
): AutomationPlatformResult {
  if (execution.completed) return rewardBatchResult(execution);
  if (error instanceof ErrorType && error.progress) throw error;
  const progress = { ...execution.progress };
  const detail =
    error instanceof RequestError
      ? error.message
      : "The reward batch update stopped. Refresh the account and inspect the affected rewards.";
  const message = `${detail} Selected ${progress.selected_count}; acknowledged ${progress.acknowledged_count}; rejected ${progress.rejected_count}; uncertain ${progress.uncertain_count}; unattempted ${progress.unattempted_count}. No automatic retry or compensation was performed.`;
  throw new ErrorType(
    progress.uncertain_count > 0 ? "unknown" : "failure",
    message,
    progress,
  );
}
export async function executeRewardBatch(
  targets: ReadonlyArray<{
    reward_id: string;
    patch: { is_enabled?: boolean; is_paused?: boolean };
  }>,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
  dispatch: () => TwitchModerationDispatch,
  resetDispatch: () => void,
  execution: RewardBatchExecution,
  ErrorType: RewardBatchErrorConstructor,
  resourceUrl: (rewardId: string) => string,
): Promise<AutomationPlatformResult> {
  for (const target of targets) {
    check();
    resetDispatch();
    try {
      await request(resourceUrl(target.reward_id), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(target.patch),
      });
    } catch (error) {
      const state = dispatch();
      if (state.phase !== "response" || state.status !== 200)
        return rewardBatchFailure(execution, error, ErrorType);
    }
    const state = dispatch();
    if (state.phase !== "response" || state.status !== 200)
      return rewardBatchFailure(
        execution,
        new RequestError(
          "The provider did not acknowledge the current reward update.",
        ),
        ErrorType,
      );
    if (execution.completed) return rewardBatchResult(execution);
    check();
  }
  return rewardBatchResult(execution);
}
