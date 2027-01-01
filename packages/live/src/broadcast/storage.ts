import type { MultistreamConfig } from "@stream3/contracts";
import * as Effect from "effect/Effect";
import { eq, sql } from "drizzle-orm";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { chmod } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import { RequestError } from "@stream3/workflows/errors";
import { identifyStorage } from "../storage.ts";
import { incompatibleInstallation } from "../installation.ts";

export const broadcastStorageVersion = 1;
export const broadcastState = sqliteTable("broadcast_state", {
  id: integer().primaryKey(),
  config: text({ mode: "json" }).$type<MultistreamConfig>().notNull(),
  recovery: integer({ mode: "boolean" }).notNull(),
  credentialGarbage: text("credential_garbage", { mode: "json" })
    .$type<string[]>()
    .notNull(),
});
export const broadcastDatabasePath = (directory: string) =>
  join(directory, "broadcast.sqlite");
const identity = sqliteTable("broadcast_identity", {
  id: integer().primaryKey(),
  hostId: text("host_id").notNull(),
  generation: text().notNull(),
  schemaVersion: integer("schema_version").notNull(),
});

/** Initialize the executor's own database after acquiring process ownership. */
export const initializeBroadcastStorage = Effect.fn(function* (
  db: EffectSQLiteNodeDatabase,
  directory: string,
  hostId: string,
) {
  yield* Effect.tryPromise(() =>
    chmod(broadcastDatabasePath(directory), 0o600),
  );
  yield* db.transaction(() =>
    Effect.gen(function* () {
      yield* identifyStorage(db, "broadcast");
      for (const statement of [
        "CREATE TABLE IF NOT EXISTS broadcast_identity(id INTEGER PRIMARY KEY CHECK(id=1),host_id TEXT NOT NULL,generation TEXT NOT NULL,schema_version INTEGER NOT NULL)",
        "CREATE TABLE IF NOT EXISTS broadcast_state(id INTEGER PRIMARY KEY,config TEXT NOT NULL,recovery INTEGER NOT NULL,credential_garbage TEXT NOT NULL)",
        "CREATE TABLE IF NOT EXISTS commands(id TEXT PRIMARY KEY,fingerprint TEXT,status TEXT,result TEXT,created INTEGER,owner TEXT NOT NULL DEFAULT 'broadcast')",
      ])
        yield* db.run(sql.raw(statement));
      const owner = yield* db
        .select()
        .from(identity)
        .where(eq(identity.id, 1))
        .get();
      if (owner && owner.schemaVersion !== broadcastStorageVersion)
        return yield* Effect.fail(incompatibleInstallation());
      if (owner && owner.hostId !== hostId)
        return yield* Effect.fail(
          new RequestError(
            "Broadcast storage belongs to a different installation.",
            409,
          ),
        );
      if (!owner)
        yield* db.insert(identity).values({
          id: 1,
          hostId,
          generation: randomUUID(),
          schemaVersion: broadcastStorageVersion,
        });
    }),
  );
});
