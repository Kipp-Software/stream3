import { randomUUID } from "node:crypto";
import type {
  TwitchBanPlan,
  TwitchModeratorRestorationJob as Job,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";
import type {
  ModeratorRestorationHooks,
  ModeratorRestorationChange,
} from "./moderator-restorations.ts";
import type { AccountRequest } from "./provider-live.ts";
import type { TwitchModerationDispatch } from "./twitch-shield.ts";
import {
  readTargetModerator,
  readTargetBanned,
  timeoutConfirmation,
} from "./twitch-restoration-observations.ts";
export type RestorationExecution = {
  hooks: ModeratorRestorationHooks;
  isCurrent: () => boolean;
  dispatch: () => TwitchModerationDispatch;
  stage: (value: "demotion" | "timeout") => void;
  changed: () => void;
  confirmation?: () => { createdAt: number; endsAt: number } | null | undefined;
};
const knownRejection = (state: TwitchModerationDispatch) =>
  state.phase === "response" &&
  [400, 401, 403, 404, 409, 422, 425, 429].includes(state.status);
async function transition(
  context: RestorationExecution,
  job: Job,
  change: ModeratorRestorationChange,
  guarded = false,
) {
  const next = await context.hooks.transition(
    { id: job.id, revision: job.revision, change },
    guarded ? context.isCurrent : undefined,
  );
  context.changed();
  return next;
}
/** A durable obligation precedes demotion. Each external attempt has a persisted token. */
export async function executeRestoringTimeout(
  plan: TwitchBanPlan,
  sendTimeout: () => Promise<unknown>,
  request: AccountRequest,
  check: () => void,
  context: RestorationExecution,
): Promise<void> {
  if (!plan.restoration?.was_moderator || plan.effective_duration === null)
    throw new RequestError("Moderator restoration plan is unavailable.");
  let job = await context.hooks.reserve(
    {
      id: plan.restoration.job_id,
      accountId: plan.account_id,
      targetId: plan.target_id,
      targetLogin: plan.target_mode === "login" ? plan.target_login : null,
      duration: plan.effective_duration,
    },
    context.isCurrent,
  );
  context.changed();
  try {
    check();
    const demotionId = randomUUID();
    context.stage("demotion");
    job = await transition(
      context,
      job,
      { type: "start-demotion", attemptId: demotionId },
      true,
    );
    let demotionError: unknown;
    try {
      check();
      await request(
        `https://api.twitch.tv/helix/moderation/moderators?${new URLSearchParams({ broadcaster_id: plan.account_id, user_id: plan.target_id })}`,
        { method: "DELETE" },
      );
    } catch (error) {
      demotionError = error;
    }
    const demotion = context.dispatch();
    if (demotion.phase !== "response" || demotion.status !== 204) {
      job = await transition(
        context,
        job,
        knownRejection(demotion)
          ? { type: "failed", attemptId: demotionId }
          : {
              type: "hold",
              stage: "demotion",
              reason: "outcome-unknown",
              attemptId: demotionId,
            },
      );
      throw (
        demotionError ??
        new RequestError("Twitch did not confirm temporary moderator removal.")
      );
    }
    job = await transition(context, job, {
      type: "demoted",
      attemptId: demotionId,
    });
    check();
    const timeoutId = randomUUID();
    context.stage("timeout");
    job = await transition(
      context,
      job,
      { type: "start-timeout", attemptId: timeoutId },
      true,
    );
    let result: unknown, timeoutError: unknown;
    try {
      check();
      result = await sendTimeout();
    } catch (error) {
      timeoutError = error;
    }
    const timeout = context.dispatch();
    if (timeout.phase !== "response" || timeout.status !== 200) {
      job = await transition(context, job, {
        type: "hold",
        stage: "timeout",
        reason: knownRejection(timeout)
          ? "provider-rejected"
          : "outcome-unknown",
        attemptId: timeoutId,
      });
      throw (
        timeoutError ??
        new RequestError(
          "Twitch did not confirm the timeout; moderator restoration needs attention.",
        )
      );
    }
    const confirmation =
      context.confirmation?.() ??
      timeoutConfirmation(
        result,
        plan.account_id,
        plan.target_id,
        plan.effective_duration,
      );
    job = await transition(
      context,
      job,
      confirmation
        ? { type: "waiting", attemptId: timeoutId, ...confirmation }
        : {
            type: "hold",
            stage: "timeout",
            reason: "confirmation-invalid",
            attemptId: timeoutId,
          },
    );
  } catch (error) {
    if (["demoting", "timing-out", "restoring"].includes(job.phase)) {
      try {
        job = await transition(context, job, {
          type: "hold",
          stage:
            job.phase === "demoting"
              ? "demotion"
              : job.phase === "timing-out"
                ? "timeout"
                : "restoration",
          reason: "persistence-unconfirmed",
          attemptId: job.lastAttemptId ?? undefined,
        });
      } catch {
        /* Persisted attempt remains visible for explicit reconciliation. */
      }
    }
    if (job.phase === "prepared")
      await transition(context, job, { type: "failed" });
    else if (job.phase === "demoted")
      await transition(context, job, {
        type: "hold",
        stage: "timeout",
        reason: "interrupted",
      });
    throw error;
  }
}
export type RestorationAttempt = {
  hooks: ModeratorRestorationHooks;
  isCurrent: () => boolean;
  dispatch: () => TwitchModerationDispatch;
  changed: () => void;
};
/** Reads can reconcile state; only an explicit/due attempt may promote once. */
export async function restoreModerator(
  job: Job,
  mode: "automatic" | "reconcile" | "restore",
  request: AccountRequest,
  check: () => void,
  context: RestorationAttempt,
): Promise<Job> {
  const update = async (
    change: ModeratorRestorationChange,
    guarded = false,
  ) => {
    job = await context.hooks.transition(
      { id: job.id, revision: job.revision, change },
      guarded ? context.isCurrent : undefined,
    );
    context.changed();
    return job;
  };
  let moderator: boolean, banned: boolean;
  try {
    moderator = await readTargetModerator(request, job.accountId, job.targetId);
    check();
    banned = await readTargetBanned(request, job.accountId, job.targetId);
    check();
  } catch (error) {
    if (
      mode === "automatic" &&
      job.phase === "waiting" &&
      context.isCurrent()
    ) {
      await update(
        {
          type: "retry-read",
          nextCheckAt: Math.max(Date.now() + 30000, job.endsAt ?? 0),
          reason: "account-unavailable",
        },
        true,
      );
      return job;
    }
    throw error;
  }
  if (moderator) return update({ type: "reconciled" }, true);
  if (banned)
    return update({ type: "hold", reason: "current-ban", stage: null }, true);
  if (mode === "reconcile") return job;
  const attemptId = randomUUID();
  await update(
    { type: "start-restore", attemptId, manual: mode === "restore" },
    true,
  );
  let providerError: unknown;
  try {
    check();
    await request(
      `https://api.twitch.tv/helix/moderation/moderators?${new URLSearchParams({ broadcaster_id: job.accountId, user_id: job.targetId })}`,
      { method: "POST" },
    );
  } catch (error) {
    providerError = error;
  }
  const response = context.dispatch();
  if (response.phase === "response" && response.status === 204)
    return update({ type: "restored", attemptId });
  await update({
    type: "hold",
    stage: "restoration",
    reason: knownRejection(response) ? "provider-rejected" : "outcome-unknown",
    attemptId,
  });
  if (providerError) return job;
  return job;
}
