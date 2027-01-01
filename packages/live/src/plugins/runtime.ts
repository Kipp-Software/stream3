import {
  type WebhookProvider,
  pluginSourceIdentity,
  validatePluginJson,
  type Overlay,
  type PluginJson,
  type PluginSource,
  type PluginData,
} from "@stream3/contracts";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Schedule from "effect/Schedule";
import * as Scope from "effect/Scope";
import * as Semaphore from "effect/Semaphore";

import { createPluginPollClient } from "./poll.ts";
import { forkLiveConsumer } from "../activation.ts";

export type { PluginData } from "@stream3/contracts";
type Connected = Extract<PluginSource, { kind: "connected" }>;

/** Caption inputs are latest state. Authorized rich chat windows are read
 * synchronously after async work so moderation cannot race a stale producer. */
export function makePluginRuntime(options: {
  pollEpoch?: (appId: string) => symbol | undefined;
  webhookEpoch?: (pluginId: string, sourceId: string) => symbol | undefined;
  readAuthenticatedPoll: (
    pluginId: string,
    source: Extract<PluginSource, { kind: "poll" }>,
  ) => Effect.Effect<PluginJson, unknown>;
  readAutomationState: (key: string) => Effect.Effect<PluginJson, unknown>;
  readSettings?: (
    appId: string,
    keys: readonly string[],
  ) => PluginJson | undefined;
  chatWindow?: (
    source: Connected,
    accountId: string | undefined,
    inputs: number,
  ) => PluginJson;
  readConnected: (
    source: Connected,
    accountId: string,
  ) => Effect.Effect<PluginJson, unknown>;
  accountId: (
    provider: Connected["provider"],
    pluginId?: string,
    settingKey?: string,
  ) => string | undefined;
  changed: () => void;
  readPoll?: (url: string, signal: AbortSignal) => Promise<string>;
  readWebhook: (
    pluginId: string,
    sourceId: string,
    provider: WebhookProvider,
  ) => Effect.Effect<PluginJson, unknown>;
}) {
  return Effect.gen(function* () {
    const owner = yield* Scope.fork(yield* Effect.scope);
    const lock = yield* Semaphore.make(1);
    const readPoll = options.readPoll ?? createPluginPollClient().read;
    type Lease = {
      source: Exclude<PluginSource, { kind: "webhook" | "settings" }>;
      pluginId: string;
      accountId?: string;
      pollEpoch?: symbol;
      scope: Scope.Closeable;
      touched: number;
      value: PluginData;
      serialized: string;
    };
    const leases = new Map<string, Lease>();
    let closed = false;
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        closed = true;
      }),
    );
    const authorized = (lease: Lease) => {
      if (lease.source.kind === "connected")
        return (
          options.accountId(
            lease.source.provider,
            lease.pluginId,
            lease.source.account,
          ) === lease.accountId
        );
      if (lease.source.kind === "poll" && lease.source.auth)
        return options.pollEpoch?.(lease.source.auth.appId) === lease.pollEpoch;
      return true;
    };
    const waiting = (lease: Lease): PluginData => ({
      status: "waiting",
      message:
        lease.source.kind === "poll"
          ? "Checking source credentials."
          : "Connect this account to display its source.",
    });
    const update = (lease: Lease, value: PluginData) => {
      if (!authorized(lease)) value = waiting(lease);
      const serialized = JSON.stringify(value);
      if (serialized !== lease.serialized) {
        lease.value = value;
        lease.serialized = serialized;
        options.changed();
      }
    };
    // The lease owns the one producer and its replaceable snapshot. No caller
    // needs an individual delivery queue or an independent replay cursor.
    const produce = (lease: Lease) => {
      const source = lease.source;
      const read: Effect.Effect<PluginJson, unknown> =
        source.kind === "automation-state"
          ? Effect.suspend(() => options.readAutomationState(source.key))
          : source.kind === "connected"
            ? Effect.suspend(() =>
                authorized(lease)
                  ? options.readConnected(source, lease.accountId!)
                  : Effect.fail(new Error("Account disconnected")),
              )
            : source.auth
              ? Effect.suspend(() =>
                  options.readAuthenticatedPoll(lease.pluginId, source),
                )
              : Effect.tryPromise((signal) =>
                  readPoll(source.url, signal),
                ).pipe(
                  Effect.flatMap((text) =>
                    Effect.try(() => validatePluginJson(JSON.parse(text))),
                  ),
                );

      const unavailable: PluginData = {
        status: "error",
        message: "Source unavailable. Retrying automatically.",
      };
      // Only idempotent reads retry. Preserve the declared poll rate on failure.
      const refresh = Effect.gen(function* () {
        if (!authorized(lease)) {
          update(lease, waiting(lease));
          return;
        }
        const value = yield* read.pipe(
          Effect.match({
            onFailure: () => unavailable,
            onSuccess: (data): PluginData => ({ status: "ready", data }),
          }),
          Effect.catchDefect(() =>
            Effect.logWarning("Plugin source read failed unexpectedly").pipe(
              Effect.as(unavailable),
            ),
          ),
        );
        update(lease, value);
      });
      return refresh.pipe(
        Effect.repeat(
          Schedule.spaced(source.kind === "poll" ? source.intervalMs : 1000),
        ),
      );
    };
    const acquire = (
      key: string,
      source: Lease["source"],
      pluginId: string,
      now: number,
      accountId?: string,
    ) =>
      Effect.uninterruptible(
        Effect.gen(function* () {
          const scope = yield* Scope.fork(owner);
          const value: PluginData = {
            status: "waiting",
            message: "Waiting for source data.",
          };
          const lease: Lease = {
            source,
            pluginId,
            accountId,
            pollEpoch:
              source.kind === "poll" && source.auth
                ? options.pollEpoch?.(source.auth.appId)
                : undefined,
            scope,
            touched: now,
            value,
            serialized: JSON.stringify(value),
          };
          leases.set(key, lease);
          // Finalizers run in reverse order, so replacement waits for the
          // adapter to stop before the lease disappears.
          yield* Scope.addFinalizer(
            scope,
            Effect.sync(() => leases.delete(key)),
          );
          yield* produce(lease).pipe(
            forkLiveConsumer("Plugin source refresh"),
            Effect.provideService(Scope.Scope, scope),
          );
          return lease;
        }),
      );
    const expire = (now: number) =>
      Effect.gen(function* () {
        for (const lease of leases.values()) {
          if (now - lease.touched >= 30_000 || !authorized(lease))
            yield* Scope.close(lease.scope, Exit.void);
        }
      });
    yield* lock
      .withPermit(Effect.flatMap(Clock.currentTimeMillis, expire))
      .pipe(
        Effect.repeat(Schedule.spaced("1 second")),
        forkLiveConsumer("Plugin lease expiry"),
      );
    // Retain a projection only while the first producer still owns its value.
    const combined = new WeakMap<
      PluginData,
      Map<string, { parts: PluginData[]; output: PluginData }>
    >();
    const empty: PluginData = { status: "ready", data: {} };
    const projections = new WeakMap<object, PluginData>();
    function ready(data: PluginJson): PluginData {
      if (!data || typeof data !== "object") return { status: "ready", data };
      const part = projections.get(data) ?? { status: "ready" as const, data };
      projections.set(data, part);
      return part;
    }
    function combine(
      inputs: [string, string][],
      parts: PluginData[],
    ): PluginData {
      if (!parts.length) return empty;
      const pending =
        parts.find((part) => part.status === "error") ??
        parts.find((part) => part.status === "waiting");
      if (pending) return pending;
      const aliases = inputs.map(([name]) => name).join(",");
      let snapshots = combined.get(parts[0]);
      const previous = snapshots?.get(aliases);
      if (
        previous &&
        parts.every((part, index) => part === previous.parts[index])
      )
        return previous.output;
      const data: Record<string, PluginJson> = {};
      for (const [index, part] of parts.entries())
        if (part.status === "ready") data[inputs[index][0]] = part.data;
      let output: PluginData;
      try {
        output = { status: "ready", data: validatePluginJson(data) };
      } catch {
        output = {
          status: "error",
          message: "Combined input data exceeds the component limit.",
        };
      }
      if (!snapshots) {
        snapshots = new Map();
        combined.set(parts[0], snapshots);
      }
      if (snapshots.size < 32 || snapshots.has(aliases))
        snapshots.set(aliases, { parts, output });
      return output;
    }
    return {
      get stats() {
        return { sources: leases.size };
      },
      read: (overlay: Overlay | null, observeChat?: () => void) =>
        lock.withPermit(
          Effect.gen(function* () {
            const result: Record<string, PluginData> = {};
            const selectedAccounts: Array<{
              layerId: string;
              provider: Connected["provider"];
              accountId: string;
              pluginId: string;
              key?: string;
            }> = [];
            const webhookValues = new Map<
              string,
              {
                pluginId: string;
                sourceId: string;
                epoch: symbol | undefined;
                layers: Set<string>;
                value: PluginData;
              }
            >();
            const refreshCurrent: Array<() => void> = [];
            const authenticatedPolls: Array<{ layerId: string; lease: Lease }> =
              [];
            if (closed || !overlay) return result;
            const now = yield* Clock.currentTimeMillis;
            yield* expire(now);
            const readSource = (
              layerId: string,
              pluginId: string,
              source: Exclude<PluginSource, { kind: "settings" }>,
            ): Effect.Effect<PluginData> =>
              Effect.gen(function* () {
                if (closed) return empty;
                if (source.kind === "webhook") {
                  const key = JSON.stringify([
                    pluginId,
                    source.id,
                    source.provider,
                  ]);
                  let current = webhookValues.get(key);
                  if (!current) {
                    const epoch = options.webhookEpoch?.(pluginId, source.id);
                    const value = yield* options
                      .readWebhook(pluginId, source.id, source.provider)
                      .pipe(
                        Effect.match({
                          onSuccess: (data): PluginData => ({
                            status: "ready",
                            data,
                          }),
                          onFailure: (): PluginData => ({
                            status: "waiting",
                            message:
                              "Configure a webhook to display this source.",
                          }),
                        }),
                      );
                    current = {
                      pluginId,
                      sourceId: source.id,
                      epoch,
                      layers: new Set(),
                      value,
                    };
                    webhookValues.set(key, current);
                  }
                  current.layers.add(layerId);
                  return current.value;
                }
                const accountId =
                  source.kind === "connected"
                    ? options.accountId(
                        source.provider,
                        pluginId,
                        source.account,
                      )
                    : undefined;
                if (source.kind === "connected" && !accountId) {
                  return {
                    status: "waiting",
                    message: "Connect this account to display its source.",
                  };
                }
                const key = pluginSourceIdentity(source, {
                  accountId,
                  pluginId: pluginId,
                });
                if (source.kind === "connected" && accountId)
                  selectedAccounts.push({
                    layerId,
                    pluginId,
                    key: source.account,
                    provider: source.provider,
                    accountId,
                  });
                let lease = leases.get(key);
                if (!lease) {
                  if (leases.size >= 128) {
                    return {
                      status: "error",
                      message: "Too many active plugin sources (128 maximum).",
                    };
                  }
                  lease = yield* acquire(key, source, pluginId, now, accountId);
                }
                lease.touched = now;
                if (source.kind === "poll" && source.auth)
                  authenticatedPolls.push({ layerId, lease });
                return authorized(lease) ? lease.value : waiting(lease);
              });
            for (const layer of overlay.layers) {
              if (
                layer.kind !== "plugin" ||
                !layer.plugin ||
                !layer.visible ||
                overlay.groups?.some(
                  (group) => group.id === layer.groupId && !group.visible,
                )
              )
                continue;
              const { manifest, componentId } = layer.plugin;
              const component = manifest.components.find(
                (item) => item.id === componentId,
              );
              if (!component) {
                result[layer.id] = {
                  status: "error",
                  message: "Plugin component is missing.",
                };
                continue;
              }
              const inputs = Object.entries(component.inputs ?? {});
              const parts: PluginData[] = [];
              const currentInputs: Array<() => void> = [];
              // Acquire every input on this pass, even if a different one is still connecting.
              for (const [, sourceId] of inputs) {
                const source = manifest.sources.find(
                  (item) => item.id === sourceId,
                );
                if (source?.kind === "settings") {
                  const index = parts.length;
                  parts.push(empty);
                  currentInputs.push(() => {
                    const data = options.readSettings?.(
                      manifest.id,
                      source.keys,
                    );
                    parts[index] =
                      data === undefined
                        ? {
                            status: "error",
                            message: "Review displayed settings in Apps.",
                          }
                        : ready(data);
                  });
                  continue;
                }
                if (
                  source?.kind === "connected" &&
                  source.topic === "chat" &&
                  options.chatWindow
                ) {
                  const index = parts.length;
                  parts.push(empty);
                  currentInputs.push(() => {
                    const account = options.accountId(
                      source.provider,
                      manifest.id,
                      source.account,
                    );
                    observeChat?.();
                    const data = options.chatWindow!(
                      source,
                      account,
                      inputs.length,
                    );
                    parts[index] = ready(data);
                  });
                  continue;
                }
                parts.push(
                  source
                    ? yield* readSource(layer.id, manifest.id, source)
                    : {
                        status: "error",
                        message: "Plugin component source is missing.",
                      },
                );
              }
              if (currentInputs.length)
                refreshCurrent.push(() => {
                  for (const apply of currentInputs) apply();
                  result[layer.id] = combine(inputs, parts);
                });
              else result[layer.id] = combine(inputs, parts);
            }
            if (closed) return {};
            for (const refresh of refreshCurrent) refresh();
            // Later webhook reads can suspend after an earlier connected layer
            // was projected. Recheck the whole response at its return boundary.
            for (const { layerId, lease } of authenticatedPolls)
              if (!authorized(lease)) result[layerId] = waiting(lease);
            for (const {
              pluginId,
              sourceId,
              epoch,
              layers,
            } of webhookValues.values())
              if (options.webhookEpoch?.(pluginId, sourceId) !== epoch)
                for (const layer of layers)
                  result[layer] = {
                    status: "waiting",
                    message: "Webhook credentials changed.",
                  };
            for (const selected of selectedAccounts)
              if (
                options.accountId(
                  selected.provider,
                  selected.pluginId,
                  selected.key,
                ) !== selected.accountId
              )
                result[selected.layerId] = {
                  status: "waiting",
                  message: "Connect this account to display its source.",
                };
            return result;
          }),
        ),
    };
  });
}
