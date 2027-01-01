import { randomUUID } from "node:crypto";
import { and, eq, like, notInArray } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import {
  AutomationInputSchema,
  presencePageLimit,
  type AutomationInput,
  type AutomationDefinition,
  type AutomationRuntimeFields,
  type MetricsSnapshot,
} from "@stream3/contracts";
import { workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import type { EventResources } from "../event-resources.ts";
import { automationClocks as clocks } from "./schema.ts";
import { readAutomationCatalog } from "./catalog-reader.ts";
import { stageAutomationInputs } from "./event-intake.ts";
import { recordAutomationAdmission } from "./admission-diagnostics.ts";

export type PresenceReady = {
  status: "ready";
  accountId: string;
  healthy: boolean;
  isCurrent(): boolean;
};
export type PresenceIdentity<R extends PresenceReady> =
  | R
  | { status: "unavailable"; reason: string };
export type PresencePolicy =
  | { mode: "recent"; withinMinutes: number }
  | { mode: "live"; intervalMinutes: number };
export type PresenceBase = {
  accountId: string;
  observedAt: number;
  historyEpoch?: string | null;
  candidates?: readonly { lastActiveAt: number }[];
  users?: readonly unknown[];
};
export interface PresenceHooks<R extends PresenceReady> {
  identity(): PresenceIdentity<R>;
  readMetrics: Effect.Effect<MetricsSnapshot, unknown>;
  now?: () => number;
  monotonic?: () => number;
}
export interface PresenceAdapter<
  R extends PresenceReady,
  B extends PresenceBase,
> {
  source: string;
  event: string;
  label: string;
  pageSize: number;
  criteria(
    trigger: Extract<
      AutomationDefinition["triggers"][number],
      { type: "event" }
    >,
  ): PresencePolicy | undefined;
  key(criteria: PresencePolicy): string;
  compare(left: PresencePolicy, right: PresencePolicy): number;
  diagnosticFields(criteria: PresencePolicy): AutomationRuntimeFields;
  permission(ready: R, criteria: PresencePolicy): string | undefined;
  sameIdentity(captured: R, latest: R): boolean;
  readRecent(
    accountId: string,
    wall: number,
    minutes: number,
  ): Effect.Effect<B, unknown>;
  readEpoch(accountId: string): Effect.Effect<string | null, unknown>;
  readLive?: (
    accountId: string,
    current: () => boolean,
    signal: AbortSignal,
  ) => Promise<B>;
  /** An opt-in account consumer shares the same live roster as deployed triggers. */
  tracking?(
    ready: R,
    now: number,
  ): Effect.Effect<
    | {
        accept(
          base: B,
          current: () => boolean,
        ): Effect.Effect<unknown, unknown>;
        failed(message: string): Effect.Effect<unknown, unknown>;
      }
    | undefined,
    unknown
  >;
  project(
    base: B,
    criteria: PresencePolicy,
    id: string,
    continuity: number,
    metrics: MetricsSnapshot | undefined,
    ready: R,
  ): AutomationRuntimeFields;
}
const minute = 60000;
const interval = (criteria: PresencePolicy) =>
  (criteria.mode === "recent" ? 1 : criteria.intervalMinutes) * minute;
type Group = {
  key: string;
  criteria: PresencePolicy;
  ids: string[];
  revision: number;
};
class PresenceError extends RequestError {}
/** Driven only by the shared automation clock; live batches exist for one tick, not a cache. */
export const makePresenceTicker = Effect.fn(function* <
  R extends PresenceReady,
  B extends PresenceBase,
>(
  store: EventResources,
  hooks: PresenceHooks<R>,
  adapter: PresenceAdapter<R, B>,
) {
  const prefix = `${adapter.source}-presence:`;
  const scope = yield* Effect.scope;
  const now = hooks.now ?? Date.now,
    monotonic = hooks.monotonic ?? (() => performance.now()),
    boot = randomUUID();
  let open = true,
    sequence = 0,
    lastWall = now(),
    lastMono = monotonic(),
    nextMinute = lastMono + minute,
    continuousSince = lastWall,
    liveBusy = false,
    busy = false,
    clockNotice = false;
  const initial = hooks.identity();
  let authority =
    initial.status === "ready" && initial.isCurrent() ? initial : undefined;
  let previousEpoch: string | null | undefined;
  const deadlines = new Map<string, { next: number; interval: number }>();
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      open = false;
    }),
  );
  const isCurrent = (captured: R) => {
    const latest = hooks.identity();
    return (
      open &&
      captured.isCurrent() &&
      latest.status === "ready" &&
      latest.isCurrent() &&
      latest.accountId === captured.accountId &&
      adapter.sameIdentity(captured, latest)
    );
  };
  const demand = (accountId?: string) =>
    Effect.gen(function* () {
      const catalog = yield* readAutomationCatalog(store.orm),
        grouped = new Map<string, Group>();
      for (const row of catalog.rows) {
        if (!row.json.enabled) continue;
        for (const trigger of row.json.definition.triggers) {
          if (
            trigger.type !== "event" ||
            trigger.event !== adapter.event ||
            (trigger.source !== adapter.source && trigger.source !== "") ||
            (accountId && trigger.accountId && trigger.accountId !== accountId)
          )
            continue;
          const criteria = adapter.criteria(trigger);
          if (!criteria) continue;
          const key = adapter.key(criteria);
          const group: Group = grouped.get(key) ?? {
            key,
            criteria,
            ids: [],
            revision: catalog.revision,
          };
          if (!group.ids.includes(row.json.definition.id))
            group.ids.push(row.json.definition.id);
          grouped.set(key, group);
        }
      }
      return [...grouped.values()].sort((a, b) =>
        adapter.compare(a.criteria, b.criteria),
      );
    });
  yield* store.events.chatTransaction(() =>
    Effect.gen(function* () {
      yield* store.orm
        .delete(clocks)
        .where(like(clocks.id, `${prefix}%`))
        .run();
      for (const group of yield* demand(authority?.accountId))
        deadlines.set(group.key, {
          next: lastMono + interval(group.criteria),
          interval: interval(group.criteria),
        });
    }),
  );
  const diagnosticInput = (group: Group, accountId = ""): AutomationInput => ({
    id: `${prefix}${boot}:${sequence}:${group.key}`,
    type: "event",
    source: adapter.source,
    event: adapter.event,
    userId: "",
    fields: {
      account_id: accountId,
      ...adapter.diagnosticFields(group.criteria),
    },
  });
  const record = (
    group: Group,
    message: string,
    accountId?: string,
    captured?: R,
  ) =>
    store.events.chatTransaction(() =>
      Effect.gen(function* () {
        if (!open) return;
        if (captured) {
          const latest = hooks.identity();
          if (
            latest.status !== "ready" ||
            latest.accountId !== captured.accountId ||
            !adapter.sameIdentity(captured, latest)
          )
            return;
        }
        const current = (yield* demand(accountId)).find(
          (current) => current.key === group.key,
        );
        for (const id of current?.ids.filter((id) => group.ids.includes(id)) ??
          [])
          yield* recordAutomationAdmission(
            store.orm,
            id,
            diagnosticInput(group, accountId),
            message,
          );
      }),
    );
  const tick = workflow(
    Effect.suspend(() => {
      if (!open || busy) return Effect.succeed(0);
      busy = true;
      return Effect.gen(function* () {
        const wall = now(),
          mono = monotonic(),
          jumped =
            mono < lastMono ||
            Math.abs(wall - lastWall - (mono - lastMono)) > 2000;
        lastWall = wall;
        lastMono = mono;
        const identity = hooks.identity(),
          ready =
            identity.status === "ready" && identity.isCurrent()
              ? identity
              : undefined;
        const changed =
          authority !== undefined
            ? !ready ||
              authority.accountId !== ready.accountId ||
              !adapter.sameIdentity(authority, ready) ||
              !authority.isCurrent()
            : ready !== undefined;
        if (changed) {
          authority = ready;
          previousEpoch = undefined;
          continuousSince = wall;
          if (ready) {
            for (const deadline of deadlines.values())
              deadline.next = mono + deadline.interval;
            nextMinute = mono + minute;
          }
        }
        if (!ready || !ready.healthy) continuousSince = wall;
        if (jumped) {
          nextMinute = mono + minute;
          continuousSince = wall;
          clockNotice = true;
          for (const deadline of deadlines.values())
            deadline.next = mono + deadline.interval;
          return 0;
        }
        if (mono < nextMinute) return 0;
        nextMinute = mono + minute;
        const tickSequence = ++sequence,
          publication = [...store.publicationIdentity()];
        const checkClock = () => {
          const currentWall = now(),
            currentMono = monotonic(),
            wallElapsed = currentWall - wall,
            monoElapsed = currentMono - mono;
          if (
            !Number.isFinite(wallElapsed) ||
            !Number.isFinite(monoElapsed) ||
            wallElapsed < 0 ||
            monoElapsed < 0 ||
            wallElapsed > minute ||
            monoElapsed > minute ||
            Math.abs(wallElapsed - monoElapsed) > 2000
          ) {
            nextMinute = currentMono + minute;
            continuousSince = currentWall;
            clockNotice = true;
            for (const deadline of deadlines.values())
              deadline.next = currentMono + deadline.interval;
            throw new PresenceError(
              `${adapter.label} presence clock changed or capture missed its minute; cadence restarts without historical tick replay.`,
              409,
            );
          }
        };
        const groups = yield* store.events.chatTransaction(() =>
          Effect.gen(function* () {
            const groups = yield* demand(ready?.accountId),
              keys = new Set(groups.map((group) => group.key));
            for (const [key] of deadlines)
              if (!keys.has(key)) deadlines.delete(key);
            for (const group of groups)
              if (!deadlines.has(group.key))
                deadlines.set(group.key, {
                  next:
                    group.criteria.mode === "recent"
                      ? mono
                      : mono + interval(group.criteria),
                  interval: interval(group.criteria),
                });
            const clockKeys = ready
              ? groups.map(
                  (group) => `${prefix}${ready.accountId}:${group.key}`,
                )
              : [];
            yield* store.orm
              .delete(clocks)
              .where(
                and(
                  like(clocks.id, `${prefix}%`),
                  clockKeys.length
                    ? notInArray(clocks.id, clockKeys)
                    : undefined,
                ),
              )
              .run();
            return groups.filter((group) => {
              const deadline = deadlines.get(group.key)!,
                due = mono >= deadline.next;
              if (due) deadline.next = mono + deadline.interval;
              return due;
            });
          }),
        );
        const allowed: Group[] = [];
        for (const group of groups) {
          if (!ready)
            yield* record(
              group,
              `${adapter.label} presence paused: ${identity.status === "unavailable" ? identity.reason : "the captured account changed"}.`,
            );
          else if (adapter.permission(ready, group.criteria))
            yield* record(
              group,
              adapter.permission(ready, group.criteria)!,
              ready.accountId,
            );
          else allowed.push(group);
        }
        if (!ready) return 0;
        const tracking = yield* (
          adapter.tracking?.(ready, wall) ?? Effect.succeed(undefined)
        );
        if (!tracking && !allowed.length) return 0;
        if (clockNotice) {
          for (const group of allowed)
            yield* record(
              group,
              `${adapter.label} presence clock changed; cadence restarted without replaying missed ticks.`,
              ready.accountId,
            );
          clockNotice = false;
        }
        const current = () => {
          checkClock();
          return isCurrent(ready);
        };
        const admit = (
          group: Group,
          base: B,
          continuity: number,
          metrics: MetricsSnapshot | undefined,
        ) =>
          workflow(
            Effect.gen(function* () {
              const id = `${prefix}${boot}:${tickSequence}:${ready.accountId}:${group.key}`;
              const latest = hooks.identity();
              const confident =
                ready.healthy &&
                latest.status === "ready" &&
                latest.healthy &&
                isCurrent(ready);
              const inputs = yield* Effect.try({
                try: () => {
                  // Select the threshold against the shared observation before
                  // slicing. Every page of one tick commits in one transaction.
                  const criteria = group.criteria;
                  const selected =
                    criteria.mode === "recent"
                      ? base.candidates?.filter(
                          (user) =>
                            user.lastActiveAt >
                              base.observedAt -
                                criteria.withinMinutes * minute &&
                            user.lastActiveAt <= base.observedAt,
                        )
                      : base.users;
                  if (!selected)
                    throw new PresenceError(
                      "Presence observation does not match the selected mode.",
                      409,
                    );
                  const pages = Math.max(
                    1,
                    Math.ceil(selected.length / adapter.pageSize),
                  );
                  if (pages > presencePageLimit)
                    throw new PresenceError(
                      `${adapter.label} presence skipped: more than ${adapter.pageSize * presencePageLimit} participants. No partial snapshot was published.`,
                      422,
                    );
                  return Array.from({ length: pages }, (_, index) => {
                    const rows = selected.slice(
                      index * adapter.pageSize,
                      (index + 1) * adapter.pageSize,
                    );
                    const page = {
                      ...base,
                      [criteria.mode === "recent" ? "candidates" : "users"]:
                        rows,
                    };
                    const fields = adapter.project(
                      page,
                      criteria,
                      id,
                      confident ? continuity : wall,
                      metrics,
                      ready,
                    );
                    return Schema.decodeUnknownSync(AutomationInputSchema)({
                      id: pages === 1 ? id : id + "." + index,
                      type: "event",
                      source: adapter.source,
                      event: adapter.event,
                      userId: "",
                      fields: {
                        ...fields,
                        page_index: index,
                        page_count: pages,
                        total_users: selected.length,
                      },
                    });
                  });
                },
                catch: (error) =>
                  error instanceof RequestError
                    ? error
                    : new PresenceError(
                        `${adapter.label} presence exceeds the supported complete snapshot contract.`,
                        422,
                      ),
              });
              return yield* store.events.chatTransaction(() =>
                Effect.gen(function* () {
                  const key = `${prefix}${ready.accountId}:${group.key}`;
                  const previous = yield* store.orm
                    .select()
                    .from(clocks)
                    .where(eq(clocks.id, key))
                    .get();
                  if (previous && previous.time >= tickSequence) return 0;
                  const check = () => {
                    const latest = hooks.identity(),
                      published = store.publicationIdentity();
                    if (
                      !current() ||
                      latest.status !== "ready" ||
                      latest.accountId !== ready.accountId ||
                      !latest.isCurrent() ||
                      !adapter.sameIdentity(ready, latest) ||
                      !!adapter.permission(latest, group.criteria) ||
                      (inputs[0].fields.continuity_status === "continuous" &&
                        !latest.healthy) ||
                      published.length !== publication.length ||
                      !publication.every((value, index) =>
                        Object.is(value, published[index]),
                      )
                    )
                      throw new PresenceError(
                        `${adapter.label} presence account, permission, continuity or publication changed before commit.`,
                        409,
                      );
                  };
                  check();
                  if (
                    (yield* readAutomationCatalog(store.orm)).revision !==
                    group.revision
                  )
                    throw new PresenceError(
                      `${adapter.label} presence deployment changed during capture; the next interval captures a fresh observation.`,
                      409,
                    );
                  if (
                    group.criteria.mode === "recent" &&
                    "historyEpoch" in base &&
                    (yield* adapter.readEpoch(ready.accountId)) !==
                      base.historyEpoch
                  )
                    throw new PresenceError(
                      `${adapter.label} user history changed after capture; the next tick captures current activity.`,
                      409,
                    );
                  if (
                    !(yield* demand(ready.accountId)).some(
                      (current) => current.key === group.key,
                    )
                  )
                    return 0;
                  const count = yield* stageAutomationInputs(
                    store.orm,
                    inputs,
                    store.events.conditionFields(),
                  );
                  yield* store.orm
                    .insert(clocks)
                    .values({ id: key, time: tickSequence })
                    .onConflictDoUpdate({
                      target: clocks.id,
                      set: { time: tickSequence },
                    })
                    .run();
                  check();
                  if (
                    (yield* readAutomationCatalog(store.orm)).revision !==
                    group.revision
                  )
                    throw new PresenceError(
                      `${adapter.label} presence deployment changed before commit.`,
                      409,
                    );
                  if (
                    group.criteria.mode === "recent" &&
                    "historyEpoch" in base &&
                    (yield* adapter.readEpoch(ready.accountId)) !==
                      base.historyEpoch
                  )
                    throw new PresenceError(
                      `${adapter.label} user history changed before presence commit.`,
                      409,
                    );
                  return count;
                }),
              );
            }),
          ).pipe(
            Effect.uninterruptible,
            Effect.catch((error) =>
              record(
                group,
                error instanceof RequestError
                  ? error.message
                  : `${adapter.label} presence could not be admitted; the next interval captures a fresh complete snapshot.`,
                ready.accountId,
                ready,
              ).pipe(Effect.as(0)),
            ),
          );
        const recentGroups = allowed.filter(
            (group) => group.criteria.mode === "recent",
          ),
          liveGroups = allowed.filter(
            (group) => group.criteria.mode === "live",
          );
        let staged = 0;
        if (recentGroups.length) {
          const base = yield* store.events
            .chatTransaction(() =>
              Effect.gen(function* () {
                if (!current())
                  throw new PresenceError(
                    `${adapter.label} presence account changed before capture.`,
                    409,
                  );
                const base = yield* adapter.readRecent(
                  ready.accountId,
                  wall,
                  Math.max(
                    ...recentGroups.map((group) =>
                      group.criteria.mode === "recent"
                        ? group.criteria.withinMinutes
                        : 0,
                    ),
                  ),
                );
                if (!current())
                  throw new PresenceError(
                    `${adapter.label} presence account changed during capture.`,
                    409,
                  );
                return base;
              }),
            )
            .pipe(
              Effect.catch((error) =>
                Effect.gen(function* () {
                  for (const group of recentGroups)
                    yield* record(
                      group,
                      error instanceof RequestError
                        ? error.message
                        : `${adapter.label} presence could not capture observed history; the next interval checks again.`,
                      ready.accountId,
                      ready,
                    );
                  return undefined;
                }),
              ),
            );
          if (base) {
            if (
              previousEpoch !== undefined &&
              previousEpoch !== base.historyEpoch
            )
              continuousSince = wall;
            previousEpoch = base.historyEpoch;
            const metrics = yield* hooks.readMetrics.pipe(
              Effect.catch(() => Effect.succeed(undefined)),
            );
            for (const group of recentGroups)
              staged += yield* admit(
                group,
                base,
                ready.healthy ? continuousSince : wall,
                metrics,
              );
          }
        }
        if ((tracking || liveGroups.length) && adapter.readLive) {
          if (liveBusy) {
            if (tracking)
              yield* tracking.failed(
                "Live roster still loading. A minute was skipped.",
              );
            for (const group of liveGroups)
              yield* record(
                group,
                `${adapter.label} live presence capture is still pending. This interval was coalesced; no historical tick is queued.`,
                ready.accountId,
              );
          } else {
            liveBusy = true;
            const liveWork = workflow(
              Effect.scoped(
                Effect.gen(function* () {
                  const controller = new AbortController();
                  const pending = Promise.resolve().then(() =>
                    adapter.readLive!(
                      ready.accountId,
                      current,
                      controller.signal,
                    ),
                  );
                  // Cancellation stops admission immediately but the actual hook must settle before this slot is released.
                  yield* Effect.addFinalizer(() =>
                    Effect.gen(function* () {
                      controller.abort();
                      yield* Effect.promise(() =>
                        pending.then(
                          () => undefined,
                          () => undefined,
                        ),
                      );
                    }),
                  );
                  const base = yield* Effect.tryPromise({
                    try: () => pending,
                    catch: () =>
                      new PresenceError(
                        `${adapter.label} live chat connections could not be captured completely. Check moderator:read:chatters, connection and collection limits; the next interval captures a fresh observation.`,
                        409,
                      ),
                  });
                  if (
                    !current() ||
                    base.accountId !== ready.accountId ||
                    base.observedAt < wall ||
                    base.observedAt > now()
                  )
                    throw new PresenceError(
                      `${adapter.label} live chat connection capture changed account, clock or observation time; this tick was skipped.`,
                      409,
                    );
                  const metrics = yield* hooks.readMetrics.pipe(
                    Effect.catch(() => Effect.succeed(undefined)),
                  );
                  if (tracking)
                    yield* tracking
                      .accept(base, current)
                      .pipe(
                        Effect.catch(() =>
                          tracking.failed(
                            "Live roster changed or could not be recorded. A minute was skipped.",
                          ),
                        ),
                      );
                  for (const group of liveGroups)
                    yield* admit(group, base, wall, metrics);
                }),
              ),
            ).pipe(
              Effect.catch((error) =>
                Effect.gen(function* () {
                  if (tracking)
                    yield* tracking.failed(
                      "Unable to capture a complete live chat roster. Check the connection and chat permissions.",
                    );
                  for (const group of liveGroups)
                    yield* record(
                      group,
                      error instanceof RequestError
                        ? error.message
                        : `${adapter.label} live presence admission failed; the next interval captures a fresh observation.`,
                      ready.accountId,
                      ready,
                    );
                }),
              ),
              Effect.ensuring(
                Effect.sync(() => {
                  liveBusy = false;
                }),
              ),
            );
            yield* Effect.forkIn(liveWork, scope);
          }
        }
        return staged;
      }).pipe(
        Effect.ensuring(
          Effect.sync(() => {
            busy = false;
          }),
        ),
      );
    }),
  );
  return { tick };
});
