import { randomUUID } from "node:crypto";
import {
  youtubeSupportReadScopes,
  type AccountConnection,
  type YoutubeBroadcastMonitoringStatus,
  type YoutubeBroadcastMonitoringChange,
} from "@stream3/contracts";
import {
  ProviderError,
  type AccountSession,
} from "@stream3/providers/accounts";
import { RequestError } from "@stream3/workflows/errors";
import {
  collectYoutubeBroadcasts,
  type YoutubeBroadcastHooks,
} from "./youtube-broadcasts.ts";
import type { AccountRequest } from "./provider-live.ts";
import { abortable } from "./abortable.ts";

type MonitoringAccount = {
  readonly connection: AccountConnection;
  readonly authorization: {
    readonly session?: Readonly<Pick<AccountSession, "accountId" | "scopes">>;
  };
  readonly generation: number;
  readonly lifecycle: "open" | "disconnecting" | "closed";
};
type MonitoringOptions = {
  hooks?: YoutubeBroadcastHooks;
  account: () => MonitoringAccount;
  stopping: () => boolean;
  signal: AbortSignal;
  selectedBroadcastId: () => string | undefined;
  changed: () => void;
  monitoredChanged: () => Promise<void> | undefined;
  schedule: () => void;
  wake: () => void;
  run: <A>(
    operation: (request: AccountRequest, check: () => void) => Promise<A>,
    options: {
      signal?: AbortSignal;
      current?: () => boolean;
      expectedStatus?: 200;
    },
  ) => Promise<A>;
};

/** Owns broadcast observations and retry state within the account lifetime */
export class YoutubeBroadcastMonitor {
  private youtubeBroadcastRead?: Promise<void>;
  private youtubeBroadcastController?: AbortController;
  private youtubeBroadcastError?: string;
  private youtubeBroadcastDiscoveryError?: string;
  private youtubeDiscoveryAttemptAt = -Infinity;
  private youtubeBroadcastRetryAt = 0;
  private youtubeNextBroadcastAt = 0;

  constructor(private readonly options: MonitoringOptions) {}
  get pending() {
    return this.youtubeBroadcastRead !== undefined;
  }
  get undiscovered() {
    return this.youtubeDiscoveryAttemptAt === -Infinity;
  }
  get dueAt() {
    return Math.max(this.youtubeNextBroadcastAt, this.youtubeBroadcastRetryAt);
  }
  resetAccount() {
    this.youtubeDiscoveryAttemptAt = -Infinity;
    this.youtubeBroadcastError = undefined;
    this.youtubeBroadcastDiscoveryError = undefined;
    this.youtubeBroadcastRetryAt = 0;
  }
  abort() {
    this.youtubeBroadcastController?.abort();
  }
  async drain() {
    await this.youtubeBroadcastRead?.catch(() => {});
  }
  async status(): Promise<YoutubeBroadcastMonitoringStatus> {
    const owner = this.options.account(),
      accountId = owner.connection.accountId;
    const hooks = this.options.hooks;
    if (!accountId || !hooks)
      return {
        accountId: null,
        revision: 0,
        autoMonitorLive: false,
        connected: false,
        health: "unavailable",
        updatedAt: null,
        inventoryUpdatedAt: null,
        inventory: [],
        monitored: [],
      };
    const status = await hooks.status(accountId);
    if (owner.connection.accountId !== accountId)
      throw new RequestError(
        "YouTube account changed. Refresh monitoring status.",
        409,
      );
    const connected =
      owner.connection.status === "connected" &&
      youtubeSupportReadScopes.some((scope) =>
        owner.authorization.session?.scopes.includes(scope),
      );
    const error =
      !connected && owner.connection.status === "connected"
        ? "Reconnect YouTube with read access to monitor broadcasts. Existing monitoring choices are retained."
        : (this.youtubeBroadcastError ?? this.youtubeBroadcastDiscoveryError);
    return {
      ...status,
      connected,
      health: !connected
        ? "unavailable"
        : error
          ? "degraded"
          : this.youtubeBroadcastRead
            ? "loading"
            : status.health,
      ...(error ? { error } : {}),
    };
  }
  private authority(accountId: string) {
    const owner = this.options.account(),
      generation = owner.generation;
    const scopes = JSON.stringify(
      [...(owner.authorization.session?.scopes ?? [])].sort(),
    );
    return {
      accountId,
      isCurrent: () =>
        !this.options.stopping() &&
        owner.lifecycle === "open" &&
        owner.generation === generation &&
        owner.connection.status === "connected" &&
        owner.authorization.session?.accountId === accountId &&
        JSON.stringify([...owner.authorization.session.scopes].sort()) ===
          scopes &&
        youtubeSupportReadScopes.some((scope) =>
          owner.authorization.session?.scopes.includes(scope),
        ),
    };
  }
  async retire(
    reason:
      | "account-disconnected"
      | "account-changed"
      | "grant-changed"
      | "shutdown",
  ) {
    const hooks = this.options.hooks,
      owner = this.options.account(),
      accountId = owner.authorization.session?.accountId;
    this.youtubeBroadcastController?.abort();
    if (!hooks || !accountId) return;
    const generation = owner.generation;
    await hooks.retire(accountId, reason, {
      accountId,
      isCurrent: () =>
        owner.generation === generation &&
        owner.authorization.session?.accountId === accountId,
    });
  }
  async change(
    accountId: string,
    change: YoutubeBroadcastMonitoringChange,
    signal?: AbortSignal,
  ) {
    const hooks = this.options.hooks;
    if (!hooks || accountId !== this.options.account().connection.accountId)
      throw new RequestError(
        "YouTube account changed. Refresh before changing monitoring.",
        409,
      );
    const pendingObservation = this.youtubeBroadcastRead;
    if (pendingObservation) {
      const current = await hooks.status(accountId);
      // Topology changes wait for captured observations while SQL checks every revision
      if (!(
        change.type === "auto" && current.autoMonitorLive === change.enabled
      ))
        await (signal
          ? abortable(signal, () => pendingObservation)
          : pendingObservation);
    }
    await this.options.run(
      async () => {
        const authority = this.authority(accountId);
        await hooks.change(
          {
            accountId,
            expectedRevision: change.revision,
            operation:
              change.type === "auto"
                ? { type: "settings", autoMonitorLive: change.enabled }
                : { type: change.type, broadcastId: change.broadcastId },
          },
          authority,
        );
      },
      { signal },
    );
    await this.options.monitoredChanged();
    this.options.wake();
    if (accountId !== this.options.account().connection.accountId)
      throw new RequestError(
        "YouTube account changed after saving monitoring. Refresh status.",
        409,
      );
    return this.status();
  }
  async refresh(accountId: string, signal?: AbortSignal) {
    if (accountId !== this.options.account().connection.accountId)
      throw new RequestError(
        "YouTube account changed. Refresh before loading broadcasts.",
        409,
      );
    if (this.youtubeBroadcastRead)
      await (
        signal
          ? abortable(signal, () => this.youtubeBroadcastRead!)
          : this.youtubeBroadcastRead
      ).catch(() => {
        if (signal?.aborted) throw signal.reason;
      });
    if (accountId !== this.options.account().connection.accountId)
      throw new RequestError(
        "YouTube account changed. Refresh before loading broadcasts.",
        409,
      );
    await this.poll(signal, true);
    if (accountId !== this.options.account().connection.accountId)
      throw new RequestError(
        "YouTube account changed after loading broadcasts. Refresh status.",
        409,
      );
    return this.status();
  }
  async poll(signal?: AbortSignal, forceDiscovery = false): Promise<void> {
    if (signal?.aborted) throw signal.reason;
    const hooks = this.options.hooks;
    if (!hooks) return;
    if (Date.now() < this.youtubeBroadcastRetryAt)
      throw new RequestError(
        "YouTube requested a pause before the next broadcast read. Wait before refreshing again.",
        429,
      );
    if (this.youtubeBroadcastRead)
      return signal
        ? abortable(signal, () => this.youtubeBroadcastRead!)
        : this.youtubeBroadcastRead;
    const controller = new AbortController();
    this.youtubeNextBroadcastAt = Date.now() + 60000;
    this.youtubeBroadcastController = controller;
    const work = (async () => {
      const accountId = this.options.account().connection.accountId;
      if (!accountId)
        throw new RequestError(
          "Connect YouTube before loading broadcasts.",
          409,
        );
      const authority = this.authority(accountId);
      try {
        const plan = await hooks.plan(accountId);
        if (controller.signal.aborted || !authority.isCurrent())
          throw new RequestError(
            "YouTube broadcast observation was superseded.",
            409,
          );
        const discover =
          forceDiscovery ||
          Date.now() - this.youtubeDiscoveryAttemptAt >= 300000;
        if (discover) this.youtubeDiscoveryAttemptAt = Date.now();
        const selectedId = this.options.selectedBroadcastId();
        const observedAt = Date.now(),
          frameId = randomUUID();
        const capture = await this.options.run(
          async (request, check) =>
            collectYoutubeBroadcasts(
              {
                accountId,
                ids: plan.ids,
                retainedIds: plan.monitoredIds,
                discover,
                selectedId,
                observedAt,
                frameId,
              },
              request,
              check,
            ),
          {
            signal: AbortSignal.any([
              controller.signal,
              this.options.signal,
              AbortSignal.timeout(12000),
            ]),
            current: authority.isCurrent,
            expectedStatus: 200,
          },
        );
        const isCurrent = () =>
          !controller.signal.aborted && authority.isCurrent();
        if (!isCurrent())
          throw new RequestError(
            "YouTube broadcast observation was superseded.",
            409,
          );
        await hooks.observe(
          {
            id: frameId,
            accountId,
            expectedRevision: plan.revision,
            expectedVersion: plan.version,
            observedAt,
            observations: capture.observations,
            missingIds: capture.missingIds,
            removedIds: capture.removedIds,
            ...(capture.inventory ? { inventory: capture.inventory } : {}),
          },
          capture.batch,
          selectedId,
          isCurrent,
          capture.metricError,
          (message) => {
            if (isCurrent()) {
              this.youtubeBroadcastError = `YouTube broadcast observations are waiting for storage. ${message}`;
              this.options.changed();
            }
          },
        );
        if (isCurrent()) {
          await this.options.monitoredChanged();
          this.youtubeBroadcastRetryAt = 0;
          this.youtubeBroadcastError = capture.metricError;
          if (capture.inventory !== undefined)
            this.youtubeBroadcastDiscoveryError = undefined;
          else if (capture.discoveryError !== undefined)
            this.youtubeBroadcastDiscoveryError = capture.discoveryError;
        }
      } catch (error) {
        const message =
          error instanceof RequestError || error instanceof ProviderError
            ? error.message
            : "YouTube broadcast observations could not complete. Last committed facts are retained; refresh or reconnect.";
        if (authority.isCurrent() && !controller.signal.aborted) {
          if (
            error instanceof ProviderError &&
            (error.status === 429 ||
              [
                "quotaExceeded",
                "dailyLimitExceeded",
                "dailyLimitExceededUnreg",
              ].includes(error.reason) ||
              error.retryAfterMs > 0)
          )
            this.youtubeBroadcastRetryAt = Math.min(
              Number.MAX_SAFE_INTEGER,
              Date.now() + Math.max(60000, error.retryAfterMs || 300000),
            );
          this.youtubeBroadcastError = message;
          await hooks.gap(accountId, authority, message);
        }
        throw error;
      }
    })();
    this.youtubeBroadcastRead = work;
    this.options.changed();
    const completed = work.finally(() => {
      if (this.youtubeBroadcastRead === work) {
        this.youtubeBroadcastRead = undefined;
        this.youtubeBroadcastController = undefined;
        this.options.changed();
        this.options.schedule();
      }
    });
    // Observe failures even when every cancellable waiter leaves
    void completed.catch(() => {});
    // UI cancellation releases its waiter while the account retains collection ownership
    return signal ? abortable(signal, () => completed) : completed;
  }
}
