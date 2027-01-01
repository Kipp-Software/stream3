import { integer, sqliteTable } from "drizzle-orm/sqlite-core";
export const elgatoDeckSettings = sqliteTable("elgato_deck_settings", {
  id: integer().primaryKey(),
  revision: integer().notNull(),
  enabled: integer({ mode: "boolean" }).notNull(),
  mcp: integer({ mode: "boolean" }).notNull(),
});
