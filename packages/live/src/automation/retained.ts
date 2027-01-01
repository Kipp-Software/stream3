import { and, eq, gt, sql } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase as Db } from "drizzle-orm/effect-sqlite-node";
import * as Effect from "effect/Effect";
import type { ApiInput } from "@stream3/contracts";
import { workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import { collectionEntries as entries, collections } from "./storage-schema.ts";
import { dataJobs } from "./plugin-data-schema.ts";

type Item = ApiInput<"/api/automations/retained/purge">;
const retained = sql`select c.namespace collection,c.app_id appId,coalesce(g.generation,0) generation,coalesce(t.revision,0) revision,coalesce(u.entries,0) entries,coalesce(u.bytes,0) bytes,coalesce(b.total,0) batches
 from community_resource_claims c left join automation_collections t on c.namespace=t.name
 left join automation_collection_generations g on c.namespace=g.collection
 left join automation_collection_usage u on c.namespace=u.collection
 left join (select collection,count(*) total from automation_collection_batches group by collection) b on b.collection=c.namespace
 where c.kind='collection' and c.status='retained' and (u.entries>0 or b.total>0)`;
const reviewed = Effect.fn(function* (db: Db, item: Item) {
  const current = yield* db.get<Item>(
    sql`${retained} and c.namespace=${item.collection}`,
  );
  if (
    !current ||
    current.appId !== item.appId ||
    current.generation !== item.generation ||
    current.revision !== item.revision ||
    current.entries !== item.entries ||
    current.bytes !== item.bytes ||
    current.batches !== item.batches
  )
    throw new RequestError(
      "The collection changed or is active again. Refresh the list before continuing.",
      409,
    );
});

// Private Studio routes. A retained namespace remains claimed even after the owner removes its rows.
export function retainedCollections(db: Db) {
  return {
    "/api/automations/retained": ({
      offset,
    }: ApiInput<"/api/automations/retained">) =>
      workflow(
        Effect.gen(function* () {
          const rows = yield* db.all<Item>(
            sql`${retained} order by c.app_id,c.namespace limit 21 offset ${offset}`,
          );
          return { items: rows.slice(0, 20), hasMore: rows.length > 20 };
        }),
      ),
    "/api/automations/retained/export": (
      item: ApiInput<"/api/automations/retained/export">,
    ) =>
      workflow(
        db.transaction(() =>
          Effect.gen(function* () {
            yield* reviewed(db, item);
            const rows = yield* db
              .select({
                key: entries.key,
                value: entries.value,
                revision: entries.revision,
              })
              .from(entries)
              .where(
                and(
                  eq(entries.collection, item.collection),
                  gt(entries.key, item.after),
                ),
              )
              .orderBy(entries.key)
              .limit(257);
            return { rows: rows.slice(0, 256), more: rows.length > 256 };
          }),
        ),
      ),
    "/api/automations/retained/purge": (item: Item) =>
      workflow(
        db.transaction(() =>
          Effect.gen(function* () {
            yield* reviewed(db, item);
            yield* db
              .delete(dataJobs)
              .where(eq(dataJobs.collection, item.collection));
            yield* db
              .delete(entries)
              .where(eq(entries.collection, item.collection));
            yield* db
              .update(collections)
              .set({ revision: sql`${collections.revision}+1` })
              .where(eq(collections.name, item.collection));
            return { removed: item.entries };
          }),
        ),
      ),
  };
}
