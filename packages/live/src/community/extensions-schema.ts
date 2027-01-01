import { sqliteTable, text } from "drizzle-orm/sqlite-core";
import type { CommunityExtensionState } from "@stream3/contracts";
export const communityExtensions = sqliteTable("community_extensions", {
  key: text().primaryKey(),
  appId: text("app_id").notNull(),
  json: text({ mode: "json" }).$type<CommunityExtensionState>().notNull(),
});
export const communityExtensionsSql = `CREATE TABLE IF NOT EXISTS community_extensions(key TEXT PRIMARY KEY,app_id TEXT NOT NULL,json TEXT NOT NULL)`;
