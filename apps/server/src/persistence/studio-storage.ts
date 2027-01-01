import { identifyStorage } from "@stream3/live/storage";
import { incompatibleInstallation } from "@stream3/live/installation";
import * as Effect from "effect/Effect";
import { eq, sql } from "drizzle-orm";
import { integer, sqliteTable } from "drizzle-orm/sqlite-core";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import { RequestError } from "@stream3/workflows/errors";
import { join } from "node:path";
import { existsSync } from "node:fs";

export const studioStorageVersion = 1;
export const studioDatabasePath = (directory: string) => {
  const path = join(directory, "studio.sqlite");
  if (!existsSync(path) && existsSync(join(directory, "stream3.sqlite")))
    throw incompatibleInstallation(directory);
  return path;
};
const schema = sqliteTable("studio_schema", {
  id: integer().primaryKey(),
  version: integer().notNull(),
});

/** Fresh Studio baseline. Never import Live data or reinterpret pre-release drafts. */
export const initializeStudioStorage = Effect.fn(function* (
  db: EffectSQLiteNodeDatabase,
  directory?: string,
) {
  yield* db.transaction(() =>
    Effect.gen(function* () {
      yield* identifyStorage(db, "studio", directory);
      const tables = yield* db.all<{ name: string }>(
        sql`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'`,
      );
      if (
        tables.length &&
        !tables.some((table) => table.name === "studio_schema")
      )
        return yield* Effect.fail(
          new RequestError("Studio storage schema is missing", 409),
        );
      if (tables.some((table) => table.name === "studio_schema")) {
        const current = yield* db
          .select()
          .from(schema)
          .where(eq(schema.id, 1))
          .get();
        if (current?.version !== studioStorageVersion)
          return yield* Effect.fail(
            new RequestError("Studio storage schema is incompatible", 409),
          );
        return;
      }
      for (const statement of [
        "CREATE TABLE studio_schema(id INTEGER PRIMARY KEY CHECK(id=1),version INTEGER NOT NULL)",
        "CREATE TABLE state(id INTEGER PRIMARY KEY CHECK(id=1),json TEXT NOT NULL)",
        "CREATE TABLE overlay_documents(id TEXT PRIMARY KEY,revision INTEGER NOT NULL DEFAULT 1,draft TEXT NOT NULL,published TEXT,token TEXT NOT NULL UNIQUE,pinned INTEGER NOT NULL DEFAULT 0,archived INTEGER NOT NULL DEFAULT 0,trashed INTEGER NOT NULL DEFAULT 0,template INTEGER NOT NULL DEFAULT 0,published_revision INTEGER NOT NULL DEFAULT 0,published_version INTEGER NOT NULL DEFAULT 0,format_version INTEGER NOT NULL DEFAULT 1)",
        "CREATE TABLE overlay_versions(overlay_id TEXT NOT NULL,version INTEGER NOT NULL,revision INTEGER NOT NULL,label TEXT NOT NULL,created TEXT NOT NULL,json TEXT NOT NULL,PRIMARY KEY(overlay_id,version))",
        "CREATE TABLE design_assets(id TEXT PRIMARY KEY,overlay_id TEXT NOT NULL,hash TEXT NOT NULL,json TEXT NOT NULL)",
        "CREATE INDEX design_assets_overlay ON design_assets(overlay_id)",
        "CREATE INDEX design_assets_content ON design_assets(hash)",
        "CREATE TABLE publication_requests(overlay_id TEXT PRIMARY KEY,request TEXT NOT NULL,status TEXT NOT NULL,receipt TEXT,error TEXT)",
        "CREATE TABLE automation_drafts(id TEXT PRIMARY KEY,json TEXT NOT NULL)",
        "CREATE TABLE automation_deployment_request(id INTEGER PRIMARY KEY CHECK(id=1),json TEXT NOT NULL)",
      ])
        yield* db.run(sql.raw(statement));
      yield* db.insert(schema).values({ id: 1, version: studioStorageVersion });
    }),
  );
});
