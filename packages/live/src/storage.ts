import { sql } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import * as Effect from "effect/Effect";
import { incompatibleInstallation } from "./installation.ts";

// SQLite file identities stay stable as each owner's schema evolves.
// Development databases had no application ID, including those already at v1.
export const storageIds = {
  studio: 0x53335354, // S3ST
  live: 0x53334c56, // S3LV
  broadcast: 0x53334243, // S3BC
} as const;

// Run inside the schema transaction. Only an empty database can acquire an ID.
export const identifyStorage = Effect.fn(function* (
  db: EffectSQLiteNodeDatabase,
  owner: keyof typeof storageIds,
  directory?: string,
) {
  const id = storageIds[owner];
  const row = yield* db.get<{ application_id: number }>(
    sql`PRAGMA application_id`,
  );
  if (row?.application_id === id) return;
  if (
    row?.application_id !== 0 ||
    (yield* db.get(sql`SELECT 1 FROM sqlite_schema LIMIT 1`))
  )
    return yield* Effect.fail(incompatibleInstallation(directory));
  yield* db.run(sql.raw("PRAGMA application_id = " + id));
});
