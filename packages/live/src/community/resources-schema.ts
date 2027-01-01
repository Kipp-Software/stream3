import { primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
export const communityResourceClaims = sqliteTable(
  "community_resource_claims",
  {
    kind: text().$type<"collection" | "jobs">().notNull(),
    namespace: text().notNull(),
    appId: text("app_id").notNull(),
    status: text().$type<"active" | "retained">().notNull(),
  },
  (table) => [primaryKey({ columns: [table.kind, table.namespace] })],
);
export const communityResourcesSql = [
  "CREATE TABLE IF NOT EXISTS community_resource_claims(kind TEXT NOT NULL,namespace TEXT NOT NULL,app_id TEXT NOT NULL,status TEXT NOT NULL,PRIMARY KEY(kind,namespace))",
];
