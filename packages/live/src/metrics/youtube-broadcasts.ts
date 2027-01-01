import { createHash, randomUUID } from "node:crypto";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { count, eq, lt } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import {
  AutomationInputSchema,
  providerInstantNanoseconds,
  YoutubeBroadcastMonitoringStatusSchema,
  youtubeBroadcastEvents,
  youtubeBroadcastFields,
  youtubeBroadcastLimit,
  youtubeBroadcastNonLiveTimeoutMs,
  type AutomationInput,
  type YoutubeBroadcastEvent,
  type YoutubeBroadcastMonitoringRow,
  type YoutubeBroadcastMonitoringStatus,
  type YoutubeBroadcastProjection,
  type YoutubeBroadcastReason,
} from "@stream3/contracts";
import { AutomationInputAdmissionError } from "../activity-journal.ts";
import {
  youtubeBroadcastAccounts,
  youtubeBroadcastFrames,
} from "../event-schema.ts";

export const youtubeBroadcastOwnerLimits = {
  accounts: 32,
  resources: 40,
  frames: 65536,
  receiptMs: 30 * 86400000,
} as const;
type Continuity = "continuous" | "partial";
type Monitor = {
  mode: "manual" | "auto";
  intent: boolean;
  active: boolean;
  epoch: string;
  monitoredAt: number;
  nonLiveSince: number | null;
  continuity: Continuity;
  last: YoutubeBroadcastProjection | null;
  knownStatus: string;
};
type Resource = {
  projection: YoutubeBroadcastProjection;
  monitor: Monitor | null;
  suppressed: boolean;
};
export type YoutubeBroadcastState = {
  accountId: string;
  revision: number;
  version: number;
  sequence: number;
  autoMonitorLive: boolean;
  connected: boolean;
  health: YoutubeBroadcastMonitoringStatus["health"];
  error?: string;
  updatedAt: number | null;
  inventoryUpdatedAt: number | null;
  inventory: string[];
  resources: Resource[];
};
export type YoutubeBroadcastAuthority = {
  readonly accountId: string;
  readonly isCurrent: () => boolean;
};
export type YoutubeBroadcastConfigurationChange = {
  readonly accountId: string;
  readonly expectedRevision: number;
  readonly operation:
    | { readonly type: "settings"; readonly autoMonitorLive: boolean }
    | { readonly type: "monitor" | "unmonitor"; readonly broadcastId: string };
};
export type YoutubeBroadcastFrame = {
  readonly id: string;
  readonly accountId: string;
  readonly expectedRevision: number;
  readonly expectedVersion: number;
  readonly observedAt: number;
  /** Complete latest-twenty window, selected only after bounded complete discovery. */
  readonly inventory?: readonly YoutubeBroadcastProjection[];
  readonly observations: readonly YoutubeBroadcastProjection[];
  readonly missingIds?: readonly string[];
  /** Missing from both the complete owned scan and a successful exact-ID read. */
  readonly removedIds?: readonly string[];
};
const initial = (accountId: string): YoutubeBroadcastState => ({
  accountId,
  revision: 0,
  version: 0,
  sequence: 0,
  autoMonitorLive: false,
  connected: false,
  health: "idle",
  updatedAt: null,
  inventoryUpdatedAt: null,
  inventory: [],
  resources: [],
});
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const digest = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const increment = (value: number) => {
  if (!Number.isSafeInteger(value + 1))
    throw new AutomationInputAdmissionError(
      "capacity",
      "YouTube broadcast observation sequence is exhausted.",
    );
  return value + 1;
};
const check = (
  accountId: string,
  now: number,
  authority: YoutubeBroadcastAuthority,
) => {
  if (!Number.isSafeInteger(now) || now < 0)
    throw new AutomationInputAdmissionError(
      "invalid",
      "Invalid YouTube broadcast observation clock.",
    );
  if (authority.accountId !== accountId || !authority.isCurrent())
    throw new AutomationInputAdmissionError(
      "superseded",
      "YouTube broadcast account or permission changed before admission.",
    );
};
const row = (resource: Resource): YoutubeBroadcastMonitoringRow => {
  const projection = resource.projection;
  return {
    id: projection.id,
    ...(projection.metadata.title !== undefined
      ? { title: projection.metadata.title }
      : {}),
    status: projection.status,
    ...(projection.metadata.privacy !== undefined
      ? { privacy: projection.metadata.privacy }
      : {}),
    ...(projection.metadata.publishedAt !== undefined
      ? { publishedAt: projection.metadata.publishedAt }
      : {}),
    monitoring: resource.monitor?.intent === true,
    ...(resource.monitor?.intent
      ? { monitoredAt: resource.monitor.monitoredAt }
      : {}),
    ...(resource.monitor?.active && resource.monitor.nonLiveSince !== null
      ? {
          nonLiveDeadline:
            resource.monitor.nonLiveSince + youtubeBroadcastNonLiveTimeoutMs,
        }
      : {}),
  };
};
const publicStatus = (
  state: YoutubeBroadcastState,
): YoutubeBroadcastMonitoringStatus => {
  const byId = new Map(
    state.resources.map((resource) => [resource.projection.id, resource]),
  );
  return Schema.decodeUnknownSync(YoutubeBroadcastMonitoringStatusSchema)({
    accountId: state.accountId,
    revision: state.revision,
    autoMonitorLive: state.autoMonitorLive,
    connected: state.connected,
    health: state.health,
    ...(state.error ? { error: state.error } : {}),
    updatedAt: state.updatedAt,
    inventoryUpdatedAt: state.inventoryUpdatedAt,
    inventory: state.inventory.map((id) => row(byId.get(id)!)),
    monitored: state.resources
      .filter((resource) => resource.monitor?.intent)
      .sort((a, b) => compare(a.projection.id, b.projection.id))
      .map(row),
  });
};
export const readYoutubeBroadcastState = (
  db: EffectSQLiteNodeDatabase,
  accountId: string,
) =>
  Effect.gen(function* () {
    const saved = yield* db
      .select()
      .from(youtubeBroadcastAccounts)
      .where(eq(youtubeBroadcastAccounts.accountId, accountId))
      .get();
    const state = saved?.json ?? initial(accountId);
    return { state, status: publicStatus(state) };
  });
export const readStatus = (db: EffectSQLiteNodeDatabase, accountId: string) =>
  readYoutubeBroadcastState(db, accountId).pipe(
    Effect.map((value) => value.status),
  );
export const readPlan = (db: EffectSQLiteNodeDatabase, accountId: string) =>
  readYoutubeBroadcastState(db, accountId).pipe(
    Effect.map(({ state }) => ({
      revision: state.revision,
      version: state.version,
      inventoryUpdatedAt: state.inventoryUpdatedAt,
      ids: state.resources.map((resource) => resource.projection.id).sort(),
      monitoredIds: state.resources
        .filter((resource) => resource.monitor?.intent || resource.suppressed)
        .map((resource) => resource.projection.id)
        .sort(),
    })),
  );
const save = (db: EffectSQLiteNodeDatabase, state: YoutubeBroadcastState) =>
  Effect.gen(function* () {
    if (
      state.inventory.length > youtubeBroadcastLimit ||
      state.resources.length > youtubeBroadcastOwnerLimits.resources ||
      state.resources.filter((resource) => resource.monitor?.intent).length >
        youtubeBroadcastLimit
    )
      throw new AutomationInputAdmissionError(
        "capacity",
        "YouTube broadcast capacity reached (20 inventory entries, 20 monitoring intents, 40 retained resources). Unmonitor a resource or wait for an eligible non-live monitor to expire; retained intent is never evicted.",
      );
    const present = yield* db
      .select({ id: youtubeBroadcastAccounts.accountId })
      .from(youtubeBroadcastAccounts)
      .where(eq(youtubeBroadcastAccounts.accountId, state.accountId))
      .get();
    if (
      !present &&
      (yield* db
        .select({ value: count() })
        .from(youtubeBroadcastAccounts)
        .get())!.value >= youtubeBroadcastOwnerLimits.accounts
    )
      throw new AutomationInputAdmissionError(
        "capacity",
        "YouTube broadcast account configuration capacity reached (32 retained accounts).",
      );
    yield* db
      .insert(youtubeBroadcastAccounts)
      .values({ accountId: state.accountId, json: state })
      .onConflictDoUpdate({
        target: youtubeBroadcastAccounts.accountId,
        set: { json: state },
      });
  });
const emit = (
  state: YoutubeBroadcastState,
  inputs: AutomationInput[],
  projection: YoutubeBroadcastProjection,
  event: YoutubeBroadcastEvent,
  now: number,
  continuity: Continuity,
  reason: YoutubeBroadcastReason,
) => {
  state.sequence = increment(state.sequence);
  inputs.push(
    Schema.decodeUnknownSync(AutomationInputSchema)({
      id: `youtube-broadcast:${digest([state.accountId, state.sequence, projection.id, event])}`,
      type: "event",
      source: "youtube",
      event,
      userId: state.accountId,
      fields: youtubeBroadcastFields(projection, event, {
        observedAt: now,
        continuity,
        reason,
      }),
    }),
  );
};
const stop = (
  state: YoutubeBroadcastState,
  inputs: AutomationInput[],
  resource: Resource,
  reason: YoutubeBroadcastReason,
  now: number,
  retainIntent = false,
) => {
  const monitor = resource.monitor;
  if (!monitor) return;
  if (monitor.active)
    emit(
      state,
      inputs,
      monitor.last ?? resource.projection,
      youtubeBroadcastEvents.monitoring_ended,
      now,
      monitor.continuity,
      reason,
    );
  monitor.active = false;
  monitor.intent = retainIntent && monitor.intent;
  monitor.nonLiveSince = null;
  monitor.continuity = "partial";
};
const start = (
  state: YoutubeBroadcastState,
  inputs: AutomationInput[],
  resource: Resource,
  mode: Monitor["mode"],
  now: number,
) => {
  if (resource.monitor?.active) return false;
  if (resource.projection.status === "complete") return false;
  const previous = resource.monitor;
  resource.monitor = {
    mode,
    intent: true,
    active: true,
    epoch: randomUUID(),
    monitoredAt: previous?.intent ? previous.monitoredAt : now,
    nonLiveSince: resource.projection.status === "live" ? null : now,
    continuity: "partial",
    last: previous?.intent ? previous.last : null,
    knownStatus: previous?.intent
      ? previous.knownStatus
      : resource.projection.status,
  };
  resource.suppressed = false;
  emit(
    state,
    inputs,
    resource.projection,
    youtubeBroadcastEvents.monitoring_started,
    now,
    "partial",
    mode === "manual" ? "manual" : "auto-live",
  );
  return true;
};
const pruneResources = (state: YoutubeBroadcastState) => {
  state.resources = state.resources.filter(
    (resource) =>
      state.inventory.includes(resource.projection.id) ||
      resource.monitor?.intent ||
      resource.monitor?.active ||
      resource.suppressed,
  );
};
const finish = (
  state: YoutubeBroadcastState,
  inputs: AutomationInput[],
  duplicate = false,
) => ({ inputs, status: publicStatus(state), duplicate });

export function configure(
  db: EffectSQLiteNodeDatabase,
  incoming: YoutubeBroadcastConfigurationChange,
  now: number,
  authority: YoutubeBroadcastAuthority,
) {
  const change = structuredClone(incoming);
  return Effect.gen(function* () {
    check(change.accountId, now, authority);
    const state = structuredClone(
      (yield* readYoutubeBroadcastState(db, change.accountId)).state,
    );
    if (state.revision !== change.expectedRevision)
      throw new AutomationInputAdmissionError(
        "superseded",
        "YouTube broadcast monitoring changed. Refresh before saving.",
      );
    const inputs: AutomationInput[] = [];
    const operation = change.operation;
    let changed = false;
    if (operation.type === "settings") {
      changed = state.autoMonitorLive !== operation.autoMonitorLive;
      state.autoMonitorLive = operation.autoMonitorLive;
      if (state.autoMonitorLive)
        for (const resource of [...state.resources].sort((a, b) =>
          compare(a.projection.id, b.projection.id),
        )) {
          if (resource.projection.status === "live" && !resource.suppressed)
            changed = start(state, inputs, resource, "auto", now) || changed;
        }
    } else {
      const resource = state.resources.find(
        (resource) => resource.projection.id === operation.broadcastId,
      );
      if (!resource)
        throw new AutomationInputAdmissionError(
          "invalid",
          "Refresh the YouTube broadcast inventory before choosing this broadcast.",
        );
      if (operation.type === "monitor") {
        if (resource.projection.status === "complete")
          throw new AutomationInputAdmissionError(
            "invalid",
            "Completed YouTube broadcasts cannot be monitored.",
          );
        changed = start(state, inputs, resource, "manual", now);
      } else {
        changed =
          resource.monitor?.intent === true ||
          resource.monitor?.active === true ||
          (resource.projection.status === "live" && !resource.suppressed);
        stop(state, inputs, resource, "manual", now);
        resource.suppressed = resource.projection.status === "live";
      }
    }
    if (!changed) return finish(state, inputs, true);
    state.revision = increment(state.revision);
    state.version = increment(state.version);
    state.connected = true;
    state.updatedAt = now;
    if (state.health === "idle" || state.health === "unavailable") {
      state.health = "loading";
      delete state.error;
    }
    pruneResources(state);
    yield* save(db, state);
    check(change.accountId, now, authority);
    return finish(state, inputs);
  });
}

export function observe(
  db: EffectSQLiteNodeDatabase,
  incoming: YoutubeBroadcastFrame,
  now: number,
  authority: YoutubeBroadcastAuthority,
) {
  const frame = structuredClone(incoming);
  return Effect.gen(function* () {
    const state = structuredClone(
      (yield* readYoutubeBroadcastState(db, frame.accountId)).state,
    );
    const fingerprint = digest(frame),
      receiptId = digest([frame.accountId, frame.id]);
    const receipt = yield* db
      .select()
      .from(youtubeBroadcastFrames)
      .where(eq(youtubeBroadcastFrames.id, receiptId))
      .get();
    if (receipt) {
      if (receipt.fingerprint !== fingerprint)
        throw new AutomationInputAdmissionError(
          "identity-conflict",
          "Retained YouTube broadcast frame does not match this payload.",
        );
      return finish(state, [], true);
    }
    check(frame.accountId, now, authority);
    if (
      frame.expectedRevision !== state.revision ||
      frame.expectedVersion !== state.version
    )
      throw new AutomationInputAdmissionError(
        "superseded",
        "YouTube broadcast monitoring or observation order changed before admission.",
      );
    if (
      !frame.id ||
      frame.id.length > 512 ||
      !Number.isSafeInteger(frame.observedAt) ||
      frame.observedAt < 0 ||
      frame.observations.length > 41 ||
      (frame.inventory?.length ?? 0) > youtubeBroadcastLimit
    )
      throw new AutomationInputAdmissionError(
        "invalid",
        "Invalid or oversized YouTube broadcast observation frame.",
      );
    if (
      (frame.missingIds?.length ?? 0) > 41 ||
      new Set(frame.missingIds).size !== (frame.missingIds?.length ?? 0) ||
      frame.missingIds?.some((id) =>
        frame.observations.some((projection) => projection.id === id),
      )
    )
      throw new AutomationInputAdmissionError(
        "invalid",
        "YouTube broadcast frame has conflicting available/missing identities.",
      );
    const all = [...(frame.inventory ?? []), ...frame.observations];
    if (
      all.some((projection) => projection.accountId !== frame.accountId) ||
      new Set(frame.observations.map((projection) => projection.id)).size !==
        frame.observations.length ||
      (frame.inventory &&
        new Set(frame.inventory.map((projection) => projection.id)).size !==
          frame.inventory.length)
    )
      throw new AutomationInputAdmissionError(
        "invalid",
        "YouTube broadcast frame identities are inconsistent.",
      );
    const inputs: AutomationInput[] = [];
    let topologyChanged = false;
    const resources = new Map(
      state.resources.map((resource) => [resource.projection.id, resource]),
    );
    const removed = new Set(frame.removedIds);
    if (
      removed.size !== (frame.removedIds?.length ?? 0) ||
      removed.size > youtubeBroadcastOwnerLimits.resources ||
      [...removed].some(
        (id) =>
          !frame.inventory ||
          !resources.has(id) ||
          all.some((item) => item.id === id),
      )
    )
      throw new AutomationInputAdmissionError(
        "invalid",
        "Inconsistent YouTube broadcast removal evidence.",
      );
    if (frame.inventory) {
      const next = frame.inventory.map((projection) => projection.id);
      if (state.inventoryUpdatedAt !== null) {
        for (const old of [...new Set([...state.inventory, ...removed])].sort())
          if (!next.includes(old))
            emit(
              state,
              inputs,
              resources.get(old)!.projection,
              youtubeBroadcastEvents.removed,
              frame.observedAt,
              "partial",
              removed.has(old) ? "observed-removed" : "inventory-removed",
            );
        for (const projection of [...frame.inventory].sort((a, b) =>
          compare(a.id, b.id),
        ))
          if (!state.inventory.includes(projection.id))
            emit(
              state,
              inputs,
              projection,
              youtubeBroadcastEvents.added,
              frame.observedAt,
              "partial",
              projection.metadata.publishedAt !== undefined &&
                providerInstantNanoseconds(projection.metadata.publishedAt) >
                  BigInt(state.inventoryUpdatedAt) * 1000000n
                ? "observed-created"
                : "inventory-added",
            );
      }
      for (const projection of frame.inventory) {
        const resource = resources.get(projection.id);
        if (resource) resource.projection = projection;
        else {
          const fresh: Resource = {
            projection,
            monitor: null,
            suppressed: false,
          };
          state.resources.push(fresh);
          resources.set(projection.id, fresh);
        }
      }
      state.inventory = next;
      state.inventoryUpdatedAt = frame.observedAt;
    }
    const observed = new Map(
      frame.observations.map((projection) => [projection.id, projection]),
    );
    for (const resource of [...state.resources].sort((a, b) =>
      compare(a.projection.id, b.projection.id),
    )) {
      if (removed.has(resource.projection.id)) {
        if (resource.monitor?.intent || resource.suppressed)
          topologyChanged = true;
        stop(state, inputs, resource, "observed-removed", frame.observedAt);
        resource.suppressed = false;
        continue;
      }
      const latest = observed.get(resource.projection.id);
      if (latest) resource.projection = latest;
      if (resource.projection.status !== "live") resource.suppressed = false;
      if (
        resource.monitor?.intent &&
        !resource.monitor.active &&
        resource.projection.status !== "complete"
      )
        topologyChanged =
          start(
            state,
            inputs,
            resource,
            resource.monitor.mode,
            frame.observedAt,
          ) || topologyChanged;
      if (
        state.autoMonitorLive &&
        resource.projection.status === "live" &&
        !resource.suppressed &&
        !resource.monitor?.active
      )
        topologyChanged =
          start(state, inputs, resource, "auto", frame.observedAt) ||
          topologyChanged;
    }
    for (const projection of [...frame.observations].sort((a, b) =>
      compare(a.id, b.id),
    )) {
      const resource = resources.get(projection.id);
      if (!resource) continue; // Extra selected-scalar observations never establish monitoring intent.
      resource.projection = projection;
      if (projection.status !== "live") resource.suppressed = false;
      const monitor = resource.monitor;
      if (!monitor || (!monitor.active && !monitor.intent)) continue;
      const previous = monitor.last;
      const status = previous?.status ?? monitor.knownStatus;
      const continuity = monitor.continuity;
      if (status !== projection.status) {
        if (projection.status === "live")
          emit(
            state,
            inputs,
            projection,
            youtubeBroadcastEvents.started,
            frame.observedAt,
            continuity,
            "observed-live",
          );
        if (status !== "complete" && projection.status === "complete")
          emit(
            state,
            inputs,
            projection,
            youtubeBroadcastEvents.ended,
            frame.observedAt,
            continuity,
            "observed-complete",
          );
      }
      if (
        previous &&
        JSON.stringify({
          status: previous.status,
          metadata: previous.metadata,
        }) !==
          JSON.stringify({
            status: projection.status,
            metadata: projection.metadata,
          })
      )
        emit(
          state,
          inputs,
          projection,
          youtubeBroadcastEvents.updated,
          frame.observedAt,
          continuity,
          "metadata-changed",
        );
      if (
        previous &&
        JSON.stringify(previous.statistics) !==
          JSON.stringify(projection.statistics)
      )
        emit(
          state,
          inputs,
          projection,
          youtubeBroadcastEvents.statistics_updated,
          frame.observedAt,
          continuity,
          "statistics-changed",
        );
      monitor.last = projection;
      monitor.knownStatus = projection.status;
      if (projection.status === "live") monitor.nonLiveSince = null;
      else monitor.nonLiveSince ??= frame.observedAt;
      if (projection.status === "complete") {
        stop(state, inputs, resource, "completed", frame.observedAt);
        topologyChanged = true;
      } else monitor.continuity = "continuous";
    }
    for (const resource of state.resources) {
      const monitor = resource.monitor;
      if (!monitor?.active) continue;
      if (frame.missingIds?.includes(resource.projection.id))
        monitor.continuity = "partial";
      if (
        monitor.nonLiveSince !== null &&
        now >= monitor.nonLiveSince + youtubeBroadcastNonLiveTimeoutMs
      ) {
        stop(state, inputs, resource, "non-live-timeout", now);
        topologyChanged = true;
      }
    }
    pruneResources(state);
    if (topologyChanged) state.revision = increment(state.revision);
    state.version = increment(state.version);
    state.connected = true;
    state.updatedAt = frame.observedAt;
    state.health = frame.missingIds?.some(
      (id) => resources.get(id)?.monitor?.active,
    )
      ? "degraded"
      : "ready";
    if (state.health === "degraded")
      state.error =
        "A monitored YouTube broadcast is unavailable; its last committed facts are retained.";
    else delete state.error;
    yield* db
      .delete(youtubeBroadcastFrames)
      .where(
        lt(
          youtubeBroadcastFrames.receivedAt,
          now - youtubeBroadcastOwnerLimits.receiptMs,
        ),
      );
    if (
      (yield* db.select({ value: count() }).from(youtubeBroadcastFrames).get())!
        .value >= youtubeBroadcastOwnerLimits.frames
    )
      throw new AutomationInputAdmissionError(
        "capacity",
        "YouTube broadcast frame receipt capacity reached (65536). Delivery is held until old receipts expire.",
      );
    yield* save(db, state);
    yield* db
      .insert(youtubeBroadcastFrames)
      .values({ id: receiptId, fingerprint, receivedAt: now });
    check(frame.accountId, now, authority);
    return finish(state, inputs);
  });
}

export function retire(
  db: EffectSQLiteNodeDatabase,
  accountId: string,
  reason: Extract<
    YoutubeBroadcastReason,
    "account-disconnected" | "account-changed" | "grant-changed" | "shutdown"
  >,
  now: number,
  authority: YoutubeBroadcastAuthority,
) {
  return Effect.gen(function* () {
    check(accountId, now, authority);
    const state = structuredClone(
        (yield* readYoutubeBroadcastState(db, accountId)).state,
      ),
      inputs: AutomationInput[] = [];
    for (const resource of [...state.resources].sort((a, b) =>
      compare(a.projection.id, b.projection.id),
    ))
      stop(state, inputs, resource, reason, now, true);
    if (!state.connected && !inputs.length) return finish(state, inputs, true);
    state.connected = false;
    state.health = "unavailable";
    state.updatedAt = now;
    state.revision = increment(state.revision);
    state.version = increment(state.version);
    yield* save(db, state);
    check(accountId, now, authority);
    return finish(state, inputs);
  });
}
export function gap(
  db: EffectSQLiteNodeDatabase,
  accountId: string,
  now: number,
  authority: YoutubeBroadcastAuthority,
  error = "YouTube broadcast observations were interrupted. Last committed facts are retained.",
) {
  return Effect.gen(function* () {
    check(accountId, now, authority);
    const state = structuredClone(
      (yield* readYoutubeBroadcastState(db, accountId)).state,
    );
    for (const resource of state.resources)
      if (resource.monitor) resource.monitor.continuity = "partial";
    state.health = "degraded";
    state.error = error.slice(0, 2000);
    state.updatedAt = now;
    state.version = increment(state.version);
    yield* save(db, state);
    check(accountId, now, authority);
    return finish(state, []);
  });
}

/** The trusted process-start boundary retires old runtime instances without discarding intent or facts. */
export function recover(db: EffectSQLiteNodeDatabase, now: number) {
  return Effect.gen(function* () {
    if (!Number.isSafeInteger(now) || now < 0)
      throw new AutomationInputAdmissionError(
        "invalid",
        "Invalid YouTube broadcast recovery clock.",
      );
    const accounts = yield* db.select().from(youtubeBroadcastAccounts);
    if (accounts.length > youtubeBroadcastOwnerLimits.accounts)
      throw new AutomationInputAdmissionError(
        "capacity",
        "YouTube broadcast retained account capacity exceeded.",
      );
    const inputs: AutomationInput[] = [],
      statuses: YoutubeBroadcastMonitoringStatus[] = [];
    for (const account of [...accounts].sort((a, b) =>
      compare(a.accountId, b.accountId),
    )) {
      const state = structuredClone(account.json);
      const active = state.resources.some(
        (resource) => resource.monitor?.active,
      );
      if (active || state.connected) {
        for (const resource of [...state.resources].sort((a, b) =>
          compare(a.projection.id, b.projection.id),
        )) {
          if (resource.monitor) resource.monitor.continuity = "partial";
          if (resource.monitor?.intent)
            stop(state, inputs, resource, "process-restarted", now, true);
        }
        state.connected = false;
        state.health = "unavailable";
        state.updatedAt = now;
        delete state.error;
        state.revision = increment(state.revision);
        state.version = increment(state.version);
        yield* save(db, state);
      }
      statuses.push(publicStatus(state));
    }
    return { inputs, statuses, duplicate: inputs.length === 0 };
  });
}
