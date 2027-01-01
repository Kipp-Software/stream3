import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
export const devices = sqliteTable("devices", {
  id: text().primaryKey(),
  name: text().notNull(),
  hash: text().notNull().unique(),
  created: text().notNull(),
});

export const remoteConfiguration = sqliteTable("remote_configuration", {
  id: integer().primaryKey(),
  hostName: text("host_name").notNull(),
  enabled: integer({ mode: "boolean" }).notNull(),
  testEntitlement: integer("test_entitlement", { mode: "boolean" }).notNull(),
});
