import type { EffectSQLiteNodeDatabase as Db } from "drizzle-orm/effect-sqlite-node";
import { and, count, eq, gt, inArray, sql, type SQL } from "drizzle-orm";
import * as Effect from "effect/Effect";
import {
  isAutomationValue,
  collectionValueError,
  collectionQueryError,
  type AutomationValue,
  type CollectionModel,
  type DataCommand,
  type StorageOperation,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";
import { communityResourceClaims as claims } from "../community/resources-schema.ts";
import { collectionEntries as entries, collections } from "./storage-schema.ts";
import { models } from "./plugin-data-schema.ts";

const limit = 150000;
const invalid = (message: string) => new RequestError(message, 422);
export const assertWritable = Effect.fn(function* (db: Db, collection: string) {
  const claim = yield* db
    .select()
    .from(claims)
    .where(and(eq(claims.kind, "collection"), eq(claims.namespace, collection)))
    .get();
  if (claim?.status === "retained")
    throw new RequestError(
      "Reinstall the owning community app before changing its retained collection",
      409,
    );
  return claim;
});
const usage = Effect.fn(function* (db: Db, name: string) {
  return (
    (yield* db.get<{ entries: number; bytes: number }>(
      sql`select entries,bytes from automation_collection_usage where collection=${name}`,
    )) ?? { entries: 0, bytes: 0 }
  );
});
export const modelFor = Effect.fn(function* (db: Db, name: string) {
  return (
    (yield* db.select().from(models).where(eq(models.collection, name)).get())
      ?.model ?? null
  );
});
type Indexed = { key: string; value: AutomationValue };
const addIndexes = Effect.fn(function* (
  db: Db,
  model: CollectionModel,
  rows: Indexed[],
  renew: boolean,
) {
  const keys: SQL[] = [],
    ages: SQL[] = [];
  const now = Date.now();
  for (const row of rows) {
    const issue = collectionValueError(row.value, model);
    if (issue) throw invalid(issue);
    const item = row.value as Record<string, AutomationValue>;
    for (const f of model.fields) {
      if ((!f.unique && !f.indexed) || !Object.hasOwn(item, f.name)) continue;
      const v = item[f.name];
      keys.push(
        sql`(${model.collection},${f.name},${row.key},${typeof v === "boolean" ? Number(v) : v},${f.unique ? 1 : 0})`,
      );
    }
    if (renew && model.ttlSeconds)
      ages.push(
        sql`(${model.collection},${row.key},${now + model.ttlSeconds * 1000})`,
      );
  }
  if (keys.length)
    yield* db
      .run(
        sql`insert into automation_collection_lookup values ${sql.join(keys, sql`,`)}`,
      )
      .pipe(
        Effect.mapError(
          () =>
            new RequestError(
              "Collection index conflict. Check unique fields.",
              409,
            ),
        ),
      );
  if (ages.length)
    yield* db.run(
      sql`insert or replace into automation_collection_expiry values ${sql.join(ages, sql`,`)}`,
    );
});
export const rebuildCollection = Effect.fn(function* (
  db: Db,
  name: string,
  model: CollectionModel | null,
  renew: boolean,
) {
  yield* db.run(
    sql`delete from automation_collection_lookup where collection=${name}`,
  );
  if (renew)
    yield* db.run(
      sql`delete from automation_collection_expiry where collection=${name}`,
    );
  if (!model) return;
  if ((yield* usage(db, name)).entries > (model.maxEntries ?? limit))
    throw invalid("Existing entries exceed the declared collection capacity.");
  let cursor = "";
  for (;;) {
    const rows = yield* db
      .select({ key: entries.key, value: entries.value })
      .from(entries)
      .where(and(eq(entries.collection, name), gt(entries.key, cursor)))
      .orderBy(entries.key)
      .limit(64);
    if (!rows.length) break;
    yield* addIndexes(db, model, rows, renew);
    cursor = rows[rows.length - 1]!.key;
  }
});
export const configureCollection = Effect.fn(function* (
  db: Db,
  name: string,
  model: CollectionModel | null,
) {
  const old = yield* modelFor(db, name);
  if (JSON.stringify(old) === JSON.stringify(model)) return;
  yield* rebuildCollection(
    db,
    name,
    model,
    old?.ttlSeconds !== model?.ttlSeconds,
  );
  yield* db
    .insert(models)
    .values({ collection: name, model })
    .onConflictDoUpdate({ target: models.collection, set: { model } });
  yield* db
    .update(collections)
    .set({ revision: sql`${collections.revision}+1` })
    .where(eq(collections.name, name));
});
type Changes = Extract<
  StorageOperation,
  { type: "collection-mutate" }
>["changes"];
export const mutateCollection = Effect.fn(function* (
  db: Db,
  name: string,
  changes: Changes,
  renew = true,
) {
  yield* assertWritable(db, name);
  const keys = changes.map((c) => c.key);
  if (!keys.length || keys.length > 64 || new Set(keys).size !== keys.length)
    throw invalid("Use 1–64 distinct collection keys.");
  const model = yield* modelFor(db, name);
  const collection = yield* db
    .select()
    .from(collections)
    .where(eq(collections.name, name))
    .get();
  if (
    !collection &&
    ((yield* db.select({ n: count() }).from(collections).get())?.n ?? 0) >= 256
  )
    throw new RequestError("Collection capacity reached (256)", 409);
  const revision = (collection?.revision ?? 0) + 1;
  const before = yield* db
    .select({ key: entries.key, revision: entries.revision })
    .from(entries)
    .where(and(eq(entries.collection, name), inArray(entries.key, keys)));
  const versions = new Map(before.map((r) => [r.key, r.revision]));
  const writes: (typeof entries.$inferInsert)[] = [];
  const deletions: string[] = [];
  for (const c of changes) {
    if ((versions.get(c.key) ?? 0) !== c.expectedRevision)
      throw new RequestError("Collection entry changed: " + c.key, 409);
    if (c.type === "delete") {
      deletions.push(c.key);
      continue;
    }
    const bytes = Buffer.byteLength(JSON.stringify(c.value));
    if (
      bytes > 2048 ||
      !isAutomationValue([{ key: c.key, revision, value: c.value }])
    )
      throw invalid(
        "Collection entries are limited to 2 KiB and two nested levels.",
      );
    writes.push({
      collection: name,
      key: c.key,
      revision,
      value: c.value,
      bytes,
    });
  }
  yield* db
    .insert(collections)
    .values({ name, revision })
    .onConflictDoUpdate({ target: collections.name, set: { revision } });
  if (model && before.length)
    yield* db.run(
      sql`delete from automation_collection_lookup where collection=${name} and key in ${keys}`,
    );
  if (deletions.length)
    yield* db
      .delete(entries)
      .where(
        and(eq(entries.collection, name), inArray(entries.key, deletions)),
      );
  if (writes.length) {
    yield* db
      .insert(entries)
      .values(writes)
      .onConflictDoUpdate({
        target: [entries.collection, entries.key],
        set: {
          revision,
          bytes: sql`excluded.bytes`,
          value: sql`excluded.value`,
        },
      });
    if (model) yield* addIndexes(db, model, writes, renew);
  }
  const total = yield* db.get<{ n: number; bytes: number }>(
    sql`select sum(entries) n,sum(bytes) bytes from automation_collection_usage`,
  );
  if (
    (yield* usage(db, name)).entries > (model?.maxEntries ?? limit) ||
    (total?.n ?? 0) > 500000 ||
    (total?.bytes ?? 0) > 256 * 1024 * 1024
  )
    throw new RequestError(
      "Collection capacity reached (declared maximum, 500000 entries or 256 MiB total)",
      409,
    );
  return { revision, changed: changes.length };
});
export const expireCollections = Effect.fn(function* (db: Db, now: number) {
  const due = yield* db.all<{ collection: string; key: string }>(
    sql`select collection,key from automation_collection_expiry where expires<=${now} order by expires limit 256`,
  );
  for (const name of new Set(due.map((d) => d.collection))) {
    const keys = due.filter((d) => d.collection === name).map((d) => d.key);
    yield* db
      .delete(entries)
      .where(and(eq(entries.collection, name), inArray(entries.key, keys)));
    yield* db
      .update(collections)
      .set({ revision: sql`${collections.revision}+1` })
      .where(eq(collections.name, name));
  }
});

const stale = () =>
  new RequestError("Collection or query changed. Start a fresh snapshot.", 409);
export const queryCollection = Effect.fn(function* (
  db: Db,
  op: DataCommand<"collection-query">,
) {
  const name = op.collection;
  const model = yield* modelFor(db, name);
  const revision =
    (yield* db
      .select()
      .from(collections)
      .where(eq(collections.name, name))
      .get())?.revision ?? 0;
  const field = model?.fields.find(
    (f) => f.name === op.index && (f.indexed || f.unique),
  );
  const reason = collectionQueryError(model ?? undefined, op);
  if (reason) throw invalid(reason);
  const scalar = field ? sql`scalar` : sql`key`;
  const table = field
    ? sql`automation_collection_lookup`
    : sql`automation_collection_entries`;
  const terms = [sql`collection=${name}`];
  if (field) terms.push(sql`field=${field.name}`);
  if (op.equal !== undefined)
    terms.push(
      sql`${scalar}=${typeof op.equal === "boolean" ? Number(op.equal) : op.equal}`,
    );
  if (op.minimum !== undefined) terms.push(sql`scalar>=${op.minimum}`);
  if (op.maximum !== undefined) terms.push(sql`scalar<=${op.maximum}`);
  const where = sql.join(terms, sql` and `);
  const direction = op.order === "desc" ? sql`desc` : sql`asc`;
  const after = op.order === "desc" ? sql`<` : sql`>`;
  const filter = JSON.stringify([
    name,
    op.index,
    op.order,
    op.minimum,
    op.maximum,
    op.equal,
    op.rankKey,
    revision,
  ]);
  const anchor = Effect.fn(function* (key: string) {
    return yield* db.get<{ v: string | number }>(
      sql`select ${scalar} v from ${table} where ${where} and key=${key}`,
    );
  });
  let seek = sql``;
  if (op.cursor) {
    let prior: unknown;
    try {
      prior = JSON.parse(op.cursor);
    } catch {
      throw stale();
    }
    if (
      !Array.isArray(prior) ||
      prior[0] !== filter ||
      typeof prior[1] !== "string"
    )
      throw stale();
    const row = yield* anchor(prior[1]);
    if (!row) throw stale();
    seek = field
      ? sql` and scalar ${after}= ${row.v} and (scalar ${after} ${row.v} or key>${prior[1]})`
      : sql` and key ${after} ${prior[1]}`;
  }
  const size = yield* usage(db, name);
  // Unfiltered keyset paging already has an exact transaction-maintained count.
  const stats =
    !field && op.equal === undefined
      ? { n: size.entries, lo: null, hi: null, total: null }
      : yield* db.get<{
          n: number;
          lo: number | null;
          hi: number | null;
          total: number | null;
        }>(
          sql`select count(*) n,${field?.type === "number" ? sql`min(scalar) lo,max(scalar) hi,sum(cast(scalar as real)) total` : sql`null lo,null hi,null total`} from ${table} where ${where}`,
        );
  if (stats?.total !== null && !Number.isFinite(stats?.total))
    throw invalid("Collection sum exceeds the numeric range.");
  const ranked = op.rankKey ? yield* anchor(op.rankKey) : undefined;
  const before = op.order === "desc" ? sql`>` : sql`<`;
  const rank = ranked
    ? ((yield* db.get<{ r: number }>(
        sql`select count(*)+1 r from ${table} where ${where} and (${scalar} ${before} ${ranked.v} or (${scalar}=${ranked.v} and key<${op.rankKey!}))`,
      ))?.r ?? null)
    : null;
  const ordered = yield* db.all<{ key: string }>(
    sql`select key from ${table} where ${where}${seek} order by ${scalar} ${direction}, key asc limit ${op.limit + 1}`,
  );
  const rows = ordered.length
    ? yield* db
        .select({
          key: entries.key,
          value: entries.value,
          revision: entries.revision,
        })
        .from(entries)
        .where(
          and(
            eq(entries.collection, name),
            inArray(
              entries.key,
              ordered.map((r) => r.key),
            ),
          ),
        )
    : [];
  const list: typeof rows = [];
  for (const { key } of ordered.slice(0, op.limit)) {
    const entry = rows.find((r) => r.key === key);
    if (!entry) throw stale();
    if (!isAutomationValue([...list, entry])) break;
    list.push(entry);
  }
  return {
    entries: list,
    nextCursor:
      ordered.length > list.length && list.length
        ? JSON.stringify([filter, list[list.length - 1]!.key])
        : null,
    revision,
    total: stats?.n ?? 0,
    sum: stats?.total ?? null,
    minimum: stats?.lo ?? null,
    maximum: stats?.hi ?? null,
    rank,
    stored: size.entries,
    usedBytes: size.bytes,
    capacity: model?.maxEntries ?? limit,
  };
});
