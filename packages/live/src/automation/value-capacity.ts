import type { EffectSQLiteNodeDatabase as Db } from "drizzle-orm/effect-sqlite-node";
import { sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import { RequestError } from "@stream3/workflows/errors";

// Global keys have their own bounded scope. No viewer write can exhaust it.
// Keep the shared viewer tally in the same transaction as the value, including
// direct deletes (e.g. retiring the current broadcast) and aborted pages.
export const valueUsageSql = [
  "CREATE TABLE IF NOT EXISTS automation_value_usage(id INTEGER PRIMARY KEY, entries INTEGER NOT NULL, bytes INTEGER NOT NULL)",
  "INSERT OR IGNORE INTO automation_value_usage SELECT 1,count(*),coalesce(sum(length(cast(value as blob))),0) FROM automation_values WHERE scope <> 'global' AND NOT EXISTS(SELECT 1 FROM automation_value_usage WHERE id=1)",
  "CREATE TRIGGER IF NOT EXISTS automation_value_insert AFTER INSERT ON automation_values WHEN NEW.scope <> 'global' BEGIN UPDATE automation_value_usage SET entries=entries+1,bytes=bytes+length(cast(NEW.value as blob)) WHERE id=1; END",
  "CREATE TRIGGER IF NOT EXISTS automation_value_update AFTER UPDATE OF value ON automation_values WHEN NEW.scope <> 'global' BEGIN UPDATE automation_value_usage SET bytes=bytes+length(cast(NEW.value as blob))-length(cast(OLD.value as blob)) WHERE id=1; END",
  "CREATE TRIGGER IF NOT EXISTS automation_value_delete AFTER DELETE ON automation_values WHEN OLD.scope <> 'global' BEGIN UPDATE automation_value_usage SET entries=entries-1,bytes=bytes-length(cast(OLD.value as blob)) WHERE id=1; END",
];
export const viewerCapacity = (temporary: boolean) => ({
  valueLimit: temporary ? 50000 : 100000,
  byteLimit: (temporary ? 32 : 64) * 1024 * 1024,
});

export const savedViewerUsage = (db: Db) =>
  Effect.gen(function* () {
    const row = yield* db.get<{ usedValues: number; usedBytes: number }>(
      sql`select entries as usedValues, bytes as usedBytes from automation_value_usage where id=1`,
    );
    if (!row)
      throw new RequestError("Saved viewer capacity is unavailable", 409);
    return { ...row, ...viewerCapacity(false) };
  });
