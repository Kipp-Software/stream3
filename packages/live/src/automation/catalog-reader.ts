import { coreControlOverrides } from "./core-control-schema.ts";
import {
  applyCoreRuntimeOverride,
  unreviewedCommandPair,
} from "./core-control-projection.ts";
import type { AutomationSaved } from "@stream3/contracts";
import { automationPlanEntries } from "./plan.ts";
import * as Effect from "effect/Effect";
import { eq } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import { automationDefinitions } from "../event-schema.ts";
import { automationClocks } from "./schema.ts";
import { automationTriggerIndex } from "./trigger-index.ts";

// A replacement takes a fresh revision, but unchanged definitions retain
// temporary overrides that Studio did not see during command review. Project
// only those rows here. The revision-keyed reader must not cache staged data.
export function retainedCommandConflict(
  orm: EffectSQLiteNodeDatabase,
  definitions: readonly AutomationSaved[],
  retained: ReadonlyMap<string, AutomationSaved>,
) {
  return Effect.gen(function* () {
    if (!retained.size || retained.size === definitions.length) return;
    const overrides = yield* orm.select().from(coreControlOverrides);
    if (!overrides.length) return;
    const byId = new Map(overrides.map((row) => [row.actionId, row]));
    const selected = new Set<string>();
    let projected = false;
    const effective = definitions.map((item) => {
      const id = item.definition.id;
      const saved = retained.get(id);
      if (!saved) {
        selected.add(id);
        return item;
      }
      const next = applyCoreRuntimeOverride(saved, byId.get(id));
      if (next !== saved) projected = true;
      return next;
    });
    if (!projected) return;
    return unreviewedCommandPair(
      effective,
      selected,
      new Map(definitions.map((item) => [item.definition.id, item])),
    );
  });
}

function reader(orm: EffectSQLiteNodeDatabase) {
  type Row = typeof automationDefinitions.$inferSelect;
  let cached:
    | {
        revision: number;
        rows: Row[];
        items: Row["json"][];
        index: ReturnType<typeof automationTriggerIndex<Row>>;
      }
    | undefined;
  const load = Effect.gen(function* () {
    const revision =
      (yield* orm
        .select({ time: automationClocks.time })
        .from(automationClocks)
        .where(eq(automationClocks.id, "revision"))
        .get())?.time ?? 0;
    if (cached?.revision === revision) return cached;
    const stored = yield* orm.select().from(automationDefinitions);
    const overrides = yield* orm.select().from(coreControlOverrides);
    const byId = new Map(overrides.map((o) => [o.actionId, o]));
    const projected = stored.map((row) => {
      const override = byId.get(row.id);
      const json = applyCoreRuntimeOverride(row.json, override);
      return json === row.json ? row : { ...row, json };
    });
    const plansChanged = overrides.some(
      (override) =>
        stored.some(
          (row) =>
            row.id === override.actionId &&
            row.json.revision === override.revision,
        ) && Object.keys(override.json.steps).length > 0,
    );
    const definitions = new Map(
      projected.map((row) => [row.id, row.json.definition]),
    );
    const rows = plansChanged
      ? projected.map((row) => ({
          ...row,
          deployed: row.deployed
            ? automationPlanEntries(row.json.definition, definitions)
            : row.deployed,
        }))
      : projected;
    const index = automationTriggerIndex(rows, (row) => row.json);
    cached = { revision, rows, items: rows.map((row) => row.json), index };
    return cached;
  });
  return load;
}
// One bounded snapshot per database, never a process-global catalog. Deployment
// changes the durable revision atomically. Call inside an admission/read transaction;
// never between definition writes and their revision update.
const readers = new WeakMap<
  EffectSQLiteNodeDatabase,
  ReturnType<typeof reader>
>();
export function readAutomationCatalog(orm: EffectSQLiteNodeDatabase) {
  let read = readers.get(orm);
  if (!read) readers.set(orm, (read = reader(orm)));
  return read;
}
