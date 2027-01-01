import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import type { InstalledPlugin } from "@stream3/contracts";
export const communityPlugins = sqliteTable("community_plugins", {
  id: text().primaryKey(),
  revision: integer().notNull(),
  json: text({ mode: "json" }).$type<InstalledPlugin>(),
});
export const pluginRevision = sqliteTable("plugin_revision", {
  id: integer().primaryKey(),
  value: integer().notNull(),
});
export const pluginWebhooks = sqliteTable("plugin_webhooks", {
  id: text().primaryKey(),
  pluginId: text("plugin_id").notNull(),
  sourceId: text("source_id").notNull(),
  provider: text({
    enum: ["kofi", "generic", "patreon", "fourthwall"],
  }).notNull(),
  revision: integer().notNull(),
  enabled: integer({ mode: "boolean" }).notNull(),
  secretRef: text("secret_ref"),
  updatedAt: integer("updated_at").notNull(),
});
