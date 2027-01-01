import { canRunManuallyWithoutArguments } from "@stream3/contracts";
import { createHash } from "node:crypto";
import { pruneDeveloperEvents } from "../developer/events.ts";
import { eq, sql } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import * as Effect from "effect/Effect";
import { workflow, type Workflow } from "@stream3/workflows";
import type {
  AutomationInput,
  AutomationSaved,
  CommunityConfiguration,
  CommunityResources,
  DeveloperEvent,
} from "@stream3/contracts";
import { developerEventState as state } from "../developer/schema.ts";
import { readAutomationCatalog } from "../automation/catalog-reader.ts";
import { changedTarget, type Target } from "./targets.ts";

type Db = EffectSQLiteNodeDatabase;
type Binding = Extract<
  CommunityConfiguration["fields"][number],
  { type: "observe" }
>;
type Watch = { appId: string; field: Binding; selection: string };
type Admit = (
  item: AutomationSaved,
  input: AutomationInput,
) => Workflow<string | null>;
const fingerprint = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
export function sourceChoices(
  rows: Effect.Success<ReturnType<typeof readAutomationCatalog>>["rows"],
  owners: ReadonlyMap<string, string>,
) {
  return rows.flatMap((row): Target[] => {
    if (!row.json.enabled || !row.deployed) return [];
    const definition = row.json.definition;
    return [
      {
        id: row.id,
        triggerId: "",
        choice: {
          type: "observe",
          name: definition.name + " · " + row.id,
          value: fingerprint([
            "observe",
            owners.get(row.id),
            row.id,
            row.json.revision,
            row.deployed,
          ]),
          revision: row.json.revision,
          queue: definition.queue,
          effects: ["Run ID and outcome only"],
        },
      },
    ];
  });
}
export function publishedViews(
  appId: string,
  resources: CommunityResources,
  publication: string,
) {
  return (resources.models ?? []).flatMap((model): Target[] => {
    if (!model.publish) return [];
    const { name, version } = model.publish;
    return [
      {
        id: appId,
        triggerId: "",
        choice: {
          type: "view",
          name: name + " · " + appId,
          queue: "",
          collection: model.collection,
          revision: version,
          effects: model.fields.map((f) => f.name + " (" + f.type + ")"),
          value: fingerprint(["view", appId, publication, model]),
        },
      },
    ];
  });
}
export function subscribed(configuration: CommunityConfiguration) {
  return configuration.fields.flatMap((field): Watch[] => {
    const selection = configuration.values[field.key];
    return field.type === "observe" &&
      typeof selection === "string" &&
      selection
      ? [{ appId: configuration.appId, field, selection }]
      : [];
  });
}
export const initializeObservations = Effect.fn(function* (db: Db) {
  yield* db.run(sql`CREATE TABLE IF NOT EXISTS community_observations(
    app TEXT NOT NULL,slot TEXT NOT NULL,selection TEXT NOT NULL,epoch TEXT NOT NULL,position INTEGER NOT NULL,
    PRIMARY KEY(app,slot))`);
  yield* db.run(sql`CREATE INDEX IF NOT EXISTS developer_lifecycle_by_source
    ON developer_events(json_extract(event,'$.data.actionId'),json_extract(event,'$.data.status'),sequence)
    WHERE json_extract(event,'$.type')='action.lifecycle'`);
});
// Called inside the settings transaction. A new choice can never replay pre-consent events.
export const updateObservations = Effect.fn(function* (
  db: Db,
  appId: string,
  next?: CommunityConfiguration,
  previous?: CommunityConfiguration,
) {
  const before = previous ? subscribed(previous) : [],
    after = next ? subscribed(next) : [];
  if (!next) {
    yield* db.run(sql`delete from community_observations where app=${appId}`);
    return;
  }
  for (const old of before) {
    if (
      !after.some(
        (w) =>
          w.field.key === old.field.key &&
          w.selection === old.selection &&
          JSON.stringify(w.field) === JSON.stringify(old.field),
      )
    )
      yield* db.run(
        sql`delete from community_observations where app=${appId} and slot=${old.field.key}`,
      );
  }
  for (const { field, selection } of after)
    yield* db.run(sql`insert or ignore into community_observations
    select ${appId},${field.key},${selection},epoch,head from developer_event_state where id=1`);
});

type Observed = Extract<DeveloperEvent, { type: "action.lifecycle" }> & {
  chain?: string[];
};
// A reader never holds a provider lease. The only checkpoint update is in the same
// transaction as normal admission. Capacity failures leave this reader retryable.
export function observationReader(
  db: Db,
  subscriptions: () => readonly Watch[],
  targets: Effect.Effect<readonly Target[], unknown>,
  owners: ReadonlyMap<string, string>,
) {
  let round = 0;
  const delayed = new WeakMap<Watch, number>();
  let backlog = false;
  return (admit: Admit): Workflow<{ more: boolean; gap?: string }> => {
    const watches = subscriptions();
    if (!watches.length) return Effect.succeed({ more: false });
    if (round >= watches.length) round = 0;
    const start = round === 0;
    const watch = watches[round++];
    const { appId, field, selection } = watch;
    const finish = (busy = false) => {
      backlog ||= busy;
      const more = round < watches.length || backlog;
      if (round >= watches.length) backlog = false;
      return more;
    };
    if ((delayed.get(watch) ?? 0) > Date.now())
      return Effect.succeed({ more: finish() });
    return workflow(
      db.transaction(() =>
        Effect.gen(function* () {
          if (
            watches !== subscriptions() ||
            owners.get(field.actionId) !== appId
          )
            return { more: false };
          const position = yield* db.get<{
            position: number;
            epoch: string;
          }>(sql`select position,epoch from community_observations
       where app=${appId} and slot=${field.key} and selection=${selection}`);
          if (!position) return { more: false };
          const current = start
            ? yield* pruneDeveloperEvents(db)
            : (yield* db.select().from(state).where(eq(state.id, 1)).get())!;
          if (
            current.head === position.position &&
            current.epoch === position.epoch
          )
            return { more: false };
          const checkpoint = (through: number) =>
            db.run(sql`update community_observations set epoch=${current.epoch},position=${through}
        where app=${appId} and slot=${field.key} and selection=${selection}`);
          if (
            position.epoch !== current.epoch ||
            position.position < current.floor
          ) {
            yield* checkpoint(
              position.epoch === current.epoch ? current.floor : current.head,
            );
            return {
              more: true,
              gap:
                appId +
                " · " +
                field.label +
                " missed expired or restored events. Review activity.",
            };
          }
          const source = (yield* targets).find(
            (t) => t.choice.type === "observe" && t.choice.value === selection,
          );
          const handler = (yield* readAutomationCatalog(db)).rows.find(
            (r) => r.id === field.actionId,
          );
          if (
            !handler?.json.enabled ||
            !handler.deployed ||
            !source ||
            owners.get(source.id) === appId
          ) {
            yield* checkpoint(current.head);
            return { more: false };
          }
          if (!canRunManuallyWithoutArguments(handler.json.definition))
            throw changedTarget();
          const rows = yield* db.all<{
            sequence: number;
            event: string;
          }>(sql`select sequence,event from developer_events
        where json_extract(event,'$.type')='action.lifecycle'
        and json_extract(event,'$.data.actionId')=${source.id}
        and json_extract(event,'$.data.status')=${field.outcome}
        and sequence>${position.position} order by sequence limit 8`);
          for (const row of rows) {
            const {
              data,
              occurredAt,
              chain = [],
            } = JSON.parse(row.event) as Observed;
            const ancestry = [...new Set([...chain, source.id])];
            if (
              data.revision !== source.choice.revision ||
              ancestry.includes(handler.id) ||
              ancestry.length >= 64
            )
              continue;
            yield* admit(handler.json, {
              id: "observe:" + field.key + ":" + data.runId,
              type: "manual",
              source: "app",
              event: "manual",
              userId: "",
              valueTriggerChain: ancestry,
              fields: {
                observedSlot: field.key,
                actionId: data.actionId,
                runId: data.runId,
                revision: data.revision,
                status: data.status,
                occurredAt,
              },
            });
          }
          yield* checkpoint(
            rows.length === 8 ? rows[7].sequence : current.head,
          );
          return { more: rows.length === 8 };
        }),
      ),
    ).pipe(
      Effect.tapError(() =>
        Effect.sync(() => {
          delayed.set(watch, Date.now() + 1000);
        }),
      ),
      Effect.map((result) => ({ ...result, more: finish(result.more) })),
    );
  };
}
