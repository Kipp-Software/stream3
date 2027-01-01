import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import type { WaveLink3Configuration } from "@stream3/contracts";
export const waveLink3Configurations = sqliteTable(
  "wave_link_3_configuration",
  {
    id: text().primaryKey(),
    revision: integer().notNull(),
    configuration: text({ mode: "json" })
      .$type<WaveLink3Configuration>()
      .notNull(),
  },
);
export const waveLink3SchemaSql =
  "CREATE TABLE IF NOT EXISTS wave_link_3_configuration(id TEXT PRIMARY KEY,revision INTEGER NOT NULL,configuration TEXT NOT NULL)";
