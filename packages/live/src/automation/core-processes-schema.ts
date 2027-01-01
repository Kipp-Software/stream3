import { sqliteTable, text } from "drizzle-orm/sqlite-core";
import type { CoreProcessWatch } from "@stream3/contracts";
export const coreProcessWatches = sqliteTable("core_process_watches", {
  id: text().primaryKey(),
  configuration: text({ mode: "json" }).$type<CoreProcessWatch>().notNull(),
});
export const coreProcessSchemaSql =
  "CREATE TABLE IF NOT EXISTS core_process_watches(id TEXT PRIMARY KEY,configuration TEXT NOT NULL)";
