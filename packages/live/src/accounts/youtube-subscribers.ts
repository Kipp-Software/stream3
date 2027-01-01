import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { ProviderError } from "@stream3/providers/accounts";
import {
  YoutubeSubscribersError,
  type YoutubeSubscriberFrame,
} from "@stream3/providers/youtube-subscribers";
import type { YoutubeSubscriberObserverStatus } from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";
export type YoutubeSubscriberAuthority = {
  readonly accountId: string;
  readonly startedAt: number;
  readonly rebase: boolean;
  readonly isCurrent: () => boolean;
  readonly onWaiting?: (message: string) => void;
};
export type YoutubeSubscriberSummary = Pick<
  YoutubeSubscriberObserverStatus,
  | "activationCutoff"
  | "lastAcceptedAt"
  | "lastScanCount"
  | "lastNewCount"
  | "lastAmbiguousCount"
>;
export interface YoutubeSubscriberHooks {
  observe(
    frame: YoutubeSubscriberFrame,
    authority: YoutubeSubscriberAuthority,
  ): Promise<{ duplicate: boolean }>;
  status(accountId: string): Promise<YoutubeSubscriberSummary>;
}
export type YoutubeSubscriberIdentity =
  | {
      status: "ready";
      accountId: string;
      key: string;
      isCurrent: () => boolean;
    }
  | { status: "unavailable"; accountId: string | null; reason: string };
const emptySummary: YoutubeSubscriberSummary = {
  activationCutoff: null,
  lastAcceptedAt: null,
  lastScanCount: null,
  lastNewCount: null,
  lastAmbiguousCount: null,
};
const interval = 10000;
const message = (error: unknown) =>
  error instanceof RequestError ||
  error instanceof ProviderError ||
  error instanceof YoutubeSubscribersError
    ? error.message.slice(0, 1000)
    : "YouTube subscriber observation could not complete. Check the account and retry later.";
/** One channel-scoped operation, driven only by the existing account timer. */
export function makeYoutubeSubscriberObserver(options: {
  hooks?: YoutubeSubscriberHooks;
  identity: () => YoutubeSubscriberIdentity;
  demanded: (accountId: string | null) => boolean;
  read: (
    accountId: string,
    id: string,
    observedAt: number,
    signal: AbortSignal,
    current: () => boolean,
  ) => Promise<YoutubeSubscriberFrame>;
  changed: () => void;
  wake: () => void;
  now?: () => number;
}) {
  const now = options.now ?? Date.now;
  type Activation = {
    identity: Extract<YoutubeSubscriberIdentity, { status: "ready" }>;
    startedAt: number;
    rebase: boolean;
    controller: AbortController;
    nextDueAt: number;
  };
  let active: Activation | undefined,
    pending: Promise<void> | undefined,
    closed = false;
  let demandAccount: string | null = null,
    lastDemand: boolean | undefined,
    rebase: { since: number; accountId: string | null } | undefined;
  let error: string | undefined,
    failures = 0;
  let retryAccount: string | null = null,
    retryAt = 0,
    readError: string | undefined;
  const current = (activation: Activation) =>
    !closed &&
    active === activation &&
    !activation.controller.signal.aborted &&
    activation.identity.isCurrent();
  const reconcile = () => {
    const identity = options.identity(),
      wanted = options.demanded(identity.accountId ?? demandAccount);
    if (identity.accountId !== null && identity.accountId !== retryAccount) {
      retryAccount = identity.accountId;
      retryAt = 0;
      readError = undefined;
    }
    if (identity.accountId !== null && identity.accountId !== demandAccount) {
      demandAccount = identity.accountId;
      lastDemand = undefined;
      if (rebase?.accountId !== null) rebase = undefined;
    }
    if (lastDemand === false && wanted)
      rebase = { since: now(), accountId: demandAccount };
    if (!wanted) rebase = undefined;
    lastDemand = wanted;
    const keep =
      !closed &&
      wanted &&
      options.hooks !== undefined &&
      identity.status === "ready";
    if (
      active &&
      (!keep ||
        identity.status !== "ready" ||
        active.identity.key !== identity.key ||
        !active.identity.isCurrent())
    ) {
      active.controller.abort();
      active = undefined;
      error = undefined;
      failures = 0;
    }
    if (keep && identity.status === "ready" && !active) {
      if (rebase?.accountId === null)
        rebase = { ...rebase, accountId: identity.accountId };
      active = {
        identity,
        startedAt: rebase?.since ?? now(),
        rebase: rebase !== undefined,
        controller: new AbortController(),
        nextDueAt: Math.max(now(), retryAt),
      };
      error = retryAt > now() ? readError : undefined;
    }
  };
  const dueAt = () => {
    reconcile();
    return active && !pending ? active.nextDueAt : Infinity;
  };
  const poll = (): Promise<void> => {
    reconcile();
    if (pending) return pending;
    const activation = active;
    if (!activation || now() < activation.nextDueAt) return Promise.resolve();
    const authority: YoutubeSubscriberAuthority = {
      accountId: activation.identity.accountId,
      startedAt: activation.startedAt,
      rebase: activation.rebase,
      isCurrent: () => current(activation),
      onWaiting: (reason) => {
        if (current(activation)) {
          error = reason.slice(0, 1000);
          options.changed();
        }
      },
    };
    const work = (async () => {
      let frame: YoutubeSubscriberFrame;
      try {
        frame = await options.read(
          authority.accountId,
          randomUUID(),
          now(),
          activation.controller.signal,
          authority.isCurrent,
        );
      } catch (cause) {
        if (current(activation)) {
          error = message(cause);
          const quota =
            cause instanceof ProviderError &&
            [
              "quotaExceeded",
              "dailyLimitExceeded",
              "dailyLimitExceededUnreg",
            ].includes(cause.reason);
          const delay = Math.max(
            quota
              ? 900000
              : Math.min(300000, interval * 2 ** Math.min(failures++, 5)),
            cause instanceof ProviderError ? cause.retryAfterMs : 0,
          );
          retryAt = Math.min(Number.MAX_SAFE_INTEGER, now() + delay);
          readError = error;
          activation.nextDueAt = retryAt;
        }
        throw cause;
      }
      let attempts = 0;
      while (current(activation)) {
        try {
          await options.hooks!.observe(frame, authority);
          if (current(activation)) {
            activation.nextDueAt = now() + interval;
            retryAt = 0;
            readError = undefined;
            failures = 0;
            error = undefined;
            if (
              rebase?.since === activation.startedAt &&
              rebase.accountId === activation.identity.accountId
            )
              rebase = undefined;
          }
          return;
        } catch (cause) {
          if (!current(activation)) throw cause;
          error =
            cause instanceof RequestError
              ? message(cause)
              : "Captured subscriber scan is waiting for durable admission. Check storage; it retries without another provider read.";
          options.changed();
          await sleep(
            Math.min(60000, 1000 * 2 ** Math.min(attempts++, 6)),
            undefined,
            { signal: activation.controller.signal },
          );
        }
      }
    })();
    pending = work;
    options.changed();
    const finish = () => {
      if (pending === work) pending = undefined;
      options.changed();
      options.wake();
    };
    void work.then(finish, finish);
    return work;
  };
  reconcile();
  return {
    reconcile,
    dueAt,
    poll,
    retire() {
      active?.controller.abort();
      active = undefined;
      error = undefined;
      failures = 0;
    },
    async status(): Promise<YoutubeSubscriberObserverStatus> {
      reconcile();
      const identity = options.identity(),
        wanted = options.demanded(identity.accountId ?? demandAccount);
      const summary =
        identity.accountId && options.hooks
          ? await options.hooks.status(identity.accountId)
          : emptySummary;
      if (options.identity().accountId !== identity.accountId)
        throw new RequestError(
          "YouTube account changed. Refresh subscriber status.",
          409,
        );
      return {
        accountId: identity.accountId,
        state: !wanted
          ? "inactive"
          : identity.status === "unavailable"
            ? "auth-required"
            : !options.hooks || error
              ? "paused"
              : "listening",
        coverage: "limited",
        pending: pending !== undefined,
        nextDueAt: pending ? null : (active?.nextDueAt ?? null),
        ...summary,
        ...(wanted &&
        (error || identity.status === "unavailable" || !options.hooks)
          ? {
              error:
                error ??
                (identity.status === "unavailable"
                  ? identity.reason
                  : "YouTube subscriber observations are unavailable on this host."),
            }
          : {}),
      };
    },
    async close() {
      closed = true;
      active?.controller.abort();
      active = undefined;
      await pending?.catch(() => {});
    },
  };
}
