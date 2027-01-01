import { sqliteTable, text } from "drizzle-orm/sqlite-core";
import type { CoreDesktopInputs, CoreDesktopWatch } from "@stream3/contracts";
export const coreDesktopWatches = sqliteTable("core_desktop_watches", {
  id: text().primaryKey(),
  json: text({ mode: "json" }).$type<CoreDesktopWatch>().notNull(),
});

export const coreDesktopInputs = sqliteTable("core_desktop_inputs", {
  id: text().primaryKey(),
  json: text({ mode: "json" }).$type<CoreDesktopInputs>().notNull(),
});
