import { developerEventLimits } from "./limits.ts";
import { sameDeveloperEventResource } from "@stream3/contracts";
import * as Effect from "effect/Effect";
import { eq, lte, lt, sql, inArray, and, gte, or, isNull } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Companion } from "./companion.ts";
import { recordStreamObservation } from "./stream-observations.ts";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import type {
  DeveloperEvent,
  DeveloperEventGrants,
  DeveloperEventType,
  AutomationRun,
} from "@stream3/contracts";
import { commitTopic } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import {
  developerGrants,
  developerEventRoute,
  developerEvents as events,
  developerEventState as state,
} from "./schema.ts";
export const eventCursor = (epoch: string, sequence: number) =>
  `${epoch}:${sequence}`;
const committedEvents = commitTopic<string>("developer.events");
export const onDeveloperEventCommit = committedEvents.subscribe;

type Entry = {
  event: DeveloperEvent & { writer?: string; chain?: readonly string[] };
  test?: boolean;
};
export const appendDeveloperEvent = (
  orm: EffectSQLiteNodeDatabase,
  event: Entry["event"],
  test = false,
) => appendDeveloperEvents(orm, [{ event, test }]);
/** Caller owns the source transaction. Batch the indexed identity check, sequence
 * reservation and prune. Local duplicate IDs are suppressed before assigning sequence. */
export const appendDeveloperEvents = (
  orm: EffectSQLiteNodeDatabase,
  entries: readonly Entry[],
) =>
  Effect.gen(function* () {
    let committed: string | undefined;
    for (let offset = 0; offset < entries.length; offset += 64) {
      const batch = entries.slice(offset, offset + 64);
      const now = Date.now();
      const ids = batch.flatMap(({ event }) =>
        event.type === "automation.event" ? [event.id] : [],
      );
      const identity = sql<string>`json_extract(${events.event}, '$.id')`;
      const seen = new Set(
        ids.length
          ? (yield* orm
              .select({ id: identity })
              .from(events)
              .where(
                and(
                  inArray(identity, ids),
                  gte(events.createdAt, now - developerEventLimits.ageMs),
                ),
              )).map((row) => row.id)
          : [],
      );
      const accepted = batch.filter(({ event }) => {
        if (event.type !== "automation.event") return true;
        if (seen.has(event.id)) return false;
        seen.add(event.id);
        return true;
      });
      if (!accepted.length) continue;
      const current = (yield* orm
        .select()
        .from(state)
        .where(eq(state.id, 1))
        .get())!;
      let head = current.head,
        total = current.bytes;
      const rows = accepted.map(({ event }) => {
        const bytes = Buffer.byteLength(JSON.stringify(event));
        total += bytes;
        return { sequence: ++head, createdAt: now, bytes, event };
      });
      yield* orm.insert(events).values(rows);
      for (const [index, { event, sequence }] of rows.entries()) {
        if (event.type === "automation.event" && !accepted[index].test)
          yield* recordStreamObservation(orm, event, sequence);
      }
      yield* orm
        .update(state)
        .set({ head, bytes: total })
        .where(eq(state.id, 1));
      yield* pruneDeveloperEvents(orm, now);
      committed = eventCursor(current.epoch, head);
    }
    if (!committed) return;
    yield* committedEvents.publish(orm, committed);
  });
export const pruneDeveloperEvents = (
  orm: EffectSQLiteNodeDatabase,
  now = Date.now(),
) =>
  Effect.gen(function* () {
    let current = (yield* orm
      .select()
      .from(state)
      .where(eq(state.id, 1))
      .get())!;
    const expired = yield* orm
      .select({
        // MAX(rowid) makes SQLite walk newest to oldest even when no rows
        // expire. The equivalent expression uses the covering created_at index.
        sequence: sql<number | null>`max(${events.sequence} + 0)`.mapWith(
          Number,
        ),
      })
      .from(events)
      .where(lt(events.createdAt, now - developerEventLimits.ageMs))
      .get();
    const original = { ...current };
    let floor = Math.max(
      current.floor,
      current.head - developerEventLimits.count,
      expired?.sequence ?? 0,
    );
    if (floor > current.floor) {
      const removed = yield* orm
        .select({
          bytes: sql<number>`coalesce(sum(${events.bytes}),0)`.mapWith(Number),
        })
        .from(events)
        .where(lte(events.sequence, floor))
        .get();
      yield* orm.delete(events).where(lte(events.sequence, floor));
      current = {
        ...current,
        floor,
        bytes: current.bytes - (removed?.bytes ?? 0),
      };
    }
    while (current.bytes > developerEventLimits.bytes) {
      const batch = yield* orm
        .select({ sequence: events.sequence, bytes: events.bytes })
        .from(events)
        .orderBy(events.sequence)
        .limit(256);
      for (const row of batch) {
        current.bytes -= row.bytes;
        floor = row.sequence;
        if (current.bytes <= developerEventLimits.bytes) break;
      }
      yield* orm.delete(events).where(lte(events.sequence, floor));
      current.floor = floor;
    }
    if (original.floor !== current.floor || original.bytes !== current.bytes)
      yield* orm
        .update(state)
        .set({ floor: current.floor, bytes: current.bytes })
        .where(eq(state.id, 1));
    return current;
  });
export const appendActionLifecycle = (
  orm: EffectSQLiteNodeDatabase,
  run: AutomationRun,
  previousStatus: AutomationRun["status"] | null,
) =>
  run.dryRun || previousStatus === run.status
    ? Effect.void
    : appendDeveloperEvent(orm, {
        id: randomUUID(),
        version: 1,
        type: "action.lifecycle",
        ...(run.input.valueTriggerChain?.length
          ? { chain: run.input.valueTriggerChain }
          : {}),
        occurredAt: run.updatedAt,
        data: {
          actionId: run.automationId,
          runId: run.id,
          revision: run.revision,
          status: run.status,
          previousStatus,
          origin: {
            ...(run.matchedTriggerId
              ? { triggerId: run.matchedTriggerId }
              : {}),
            type: run.input.type,
            source: run.input.source.startsWith("developer:")
              ? "developer"
              : run.input.source,
            event: run.input.event,
          },
        },
      });
export function permittedDeveloperEvent(
  event: DeveloperEvent,
  grants: DeveloperEventGrants,
) {
  switch (event.type) {
    case "automation.event":
      return (
        grants.automation?.some(
          (rule) =>
            rule.event === event.data.event &&
            sameDeveloperEventResource(rule.resource, event.data.resource),
        ) ?? false
      );
    case "catalog.changed":
      return grants.catalogIds?.includes(event.data.actionId) ?? false;
    case "step.lifecycle":
      return grants.stepActionIds?.includes(event.data.actionId) ?? false;
    case "schedule.fired":
      return grants.scheduleActionIds?.includes(event.data.actionId) ?? false;
    case "action.lifecycle":
      return grants.actionIds.includes(event.data.actionId);
    case "variable.changed":
      return grants.variables.some(
        (rule) =>
          rule.scope === event.data.scope &&
          event.data.key.startsWith(rule.keyPrefix),
      );
  }
}
// The index selects a small candidate page in sequence order across all
// granted routes. Exact variable prefixes, feed writers and current authority
// remain checked at delivery even when a route matches.
function eventRoutes(
  grants: DeveloperEventGrants,
  types: readonly DeveloperEventType[],
  companion?: Companion,
) {
  const route = sql.raw(developerEventRoute);
  const routes = new Set<string>();
  if (types.includes("automation.event"))
    for (const { event, resource } of grants.automation ?? []) {
      const id =
        resource.type === "account"
          ? resource.accountId
          : resource.type === "connection"
            ? resource.connectionId
            : resource.type === "custom" || resource.type === "webhook"
              ? resource.name
              : null;
      routes.add(
        JSON.stringify([
          "automation.event",
          event,
          resource.type,
          id,
          resource.type === "webhook" ? resource.sourceId : null,
        ]),
      );
    }
  if (types.includes("catalog.changed"))
    for (const action of grants.catalogIds ?? [])
      routes.add(JSON.stringify(["catalog.changed", action, null, null, null]));
  if (types.includes("step.lifecycle"))
    for (const action of grants.stepActionIds ?? [])
      routes.add(JSON.stringify(["step.lifecycle", action, null, null, null]));
  if (types.includes("schedule.fired"))
    for (const action of grants.scheduleActionIds ?? [])
      routes.add(JSON.stringify(["schedule.fired", action, null, null, null]));
  if (types.includes("action.lifecycle"))
    for (const action of grants.actionIds)
      routes.add(
        JSON.stringify(["action.lifecycle", action, null, null, null]),
      );
  const key = sql`json_extract(event, '$.data.key')`;
  const variables = types.includes("variable.changed")
    ? companion
      ? companion.feeds.filter((f) => f.observe)
      : grants.variables
    : [];
  const filters = variables.map((rule) => {
    const value = JSON.stringify([
      "variable.changed",
      rule.scope,
      null,
      null,
      null,
    ]);
    routes.add(value);
    // Variable prefixes are restricted to lower-case letters, digits and
    // underscores. In SQLite GLOB an underscore is a literal character.
    return and(
      eq(route, value),
      "key" in rule
        ? eq(key, rule.key)
        : sql`${key} GLOB ${rule.keyPrefix + "*"}`,
    );
  });
  if (!routes.size) return undefined;
  return and(
    routes.size === 1
      ? eq(route, [...routes][0])
      : sql`${route} IN (SELECT value FROM json_each(${JSON.stringify([...routes])}))`,
    filters.length ? or(isNull(key), ...filters) : undefined,
  );
}

export const readDeveloperEvents = (
  orm: EffectSQLiteNodeDatabase,
  grants: DeveloperEventGrants,
  types: readonly DeveloperEventType[],
  cursor?: string,
  companion?: Companion,
  capacity: number = developerEventLimits.window,
) =>
  Effect.gen(function* () {
    const current = yield* pruneDeveloperEvents(orm);
    const head = eventCursor(current.epoch, current.head);
    let sequence = current.head;
    let gap: "epoch" | "expired" | null = null;
    if (cursor !== undefined) {
      const match = /^([a-f0-9-]{36}):(0|[1-9][0-9]*)$/.exec(cursor);
      if (!match || !Number.isSafeInteger(Number(match[2])))
        throw new RequestError("Invalid event cursor", 400);
      sequence = Number(match[2]);
      if (match[1] !== current.epoch) gap = "epoch";
      else if (sequence < current.floor) gap = "expired";
      else if (sequence > current.head)
        throw new RequestError("Event cursor is ahead of the stream", 400);
    }
    if (gap)
      return {
        head,
        cursor: eventCursor(current.epoch, current.floor),
        gap,
        events: [],
      };
    if (sequence === current.head || !capacity)
      return {
        head,
        cursor: eventCursor(current.epoch, sequence),
        gap: null,
        events: [],
      };

    const selected = eventRoutes(grants, types, companion);
    if (!selected) return { head, cursor: head, gap: null, events: [] };

    // Bound the candidate merge, including for grants spanning hundreds of
    // routes. Only fetch payloads for the selected IDs, never the full scan.
    const through = Math.min(current.head, sequence + 4096);
    const limit = Math.min(capacity, developerEventLimits.window);
    const rows = yield* orm
      .select()
      .from(events)
      .where(sql`${events.sequence} IN (
        SELECT sequence FROM developer_events INDEXED BY developer_event_routes
        WHERE ${selected} AND sequence > ${sequence} AND sequence <= ${through}
        ORDER BY sequence LIMIT ${limit}
      )`)
      .orderBy(events.sequence);
    return {
      head,
      cursor: eventCursor(
        current.epoch,
        rows.length < limit ? through : rows[rows.length - 1].sequence,
      ),
      gap: null,
      events: rows.flatMap((row) => {
        const { writer, chain: _chain, ...event } = row.event;
        if (
          !types.includes(event.type) ||
          (companion && row.sequence <= companion.startSequence)
        )
          return [];
        const cursor = eventCursor(current.epoch, row.sequence);
        if (companion && event.type === "variable.changed") {
          const feed = companion.feeds.find(
            (f) =>
              f.observe &&
              f.scope === event.data.scope &&
              f.key === event.data.key &&
              writer &&
              f.actionIds.includes(writer),
          );
          if (!feed) return [];
          // The previous value may belong to a different writer. Never relay it to the app.
          event.data = {
            ...event.data,
            feed: feed.name,
            values: event.data.values
              ? { previous: null, current: event.data.values.current }
              : null,
          };
        } else if (!permittedDeveloperEvent(event, grants)) return [];
        return [{ cursor, event }];
      }),
    };
  });

/** A firing and its clock advance commit together, including when a condition
 * prevented admission. Only store the public envelope while someone observes. */
export function appendScheduleFired(
  orm: EffectSQLiteNodeDatabase,
  occurredAt: number,
  data: Extract<DeveloperEvent, { type: "schedule.fired" }>["data"],
) {
  return Effect.gen(function* () {
    const observer = yield* orm
      .select({ id: developerGrants.id })
      .from(developerGrants)
      .where(
        sql`${developerGrants.expiresAt} > ${occurredAt} and exists (select 1 from json_each(${developerGrants.events},'$.scheduleActionIds') where value=${data.actionId})`,
      )
      .limit(1)
      .get();
    if (observer)
      yield* appendDeveloperEvent(orm, {
        version: 1,
        id: randomUUID(),
        type: "schedule.fired",
        occurredAt,
        data,
      });
  });
}
