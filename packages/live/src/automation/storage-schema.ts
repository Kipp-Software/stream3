import { dataSql } from "./plugin-data-schema.ts";
import {
  integer,
  primaryKey,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";
import type {
  AutomationValue,
  AutomationRuntimeFields,
} from "@stream3/contracts";
export const collections = sqliteTable("automation_collections", {
  name: text().primaryKey(),
  revision: integer().notNull(),
});
export const collectionEntries = sqliteTable(
  "automation_collection_entries",
  {
    collection: text()
      .notNull()
      .references(() => collections.name, { onDelete: "cascade" }),
    key: text().notNull(),
    revision: integer().notNull(),
    value: text({ mode: "json" }).$type<AutomationValue>().notNull(),
    bytes: integer().notNull(),
  },
  (table) => [primaryKey({ columns: [table.collection, table.key] })],
);
export const scheduledJobs = sqliteTable(
  "automation_scheduled_jobs",
  {
    namespace: text().notNull(),
    key: text().notNull(),
    revision: integer().notNull(),
    dueAt: integer("due_at").notNull(),
    intervalMs: integer("interval_ms").notNull(),
    event: text().notNull(),
    fields: text({ mode: "json" }).$type<AutomationRuntimeFields>().notNull(),
    status: text().$type<"scheduled" | "completed" | "cancelled">().notNull(),
  },
  (table) => [primaryKey({ columns: [table.namespace, table.key] })],
);
export const automationStorageSql = [
  "CREATE TABLE IF NOT EXISTS automation_collections(name TEXT PRIMARY KEY,revision INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS automation_collection_entries(collection TEXT NOT NULL REFERENCES automation_collections(name) ON DELETE CASCADE,key TEXT NOT NULL,revision INTEGER NOT NULL,value TEXT NOT NULL,bytes INTEGER NOT NULL,PRIMARY KEY(collection,key))",
  "CREATE TABLE IF NOT EXISTS automation_scheduled_jobs(namespace TEXT NOT NULL,key TEXT NOT NULL,revision INTEGER NOT NULL,due_at INTEGER NOT NULL,interval_ms INTEGER NOT NULL,event TEXT NOT NULL,fields TEXT NOT NULL,status TEXT NOT NULL,PRIMARY KEY(namespace,key))",
  "CREATE INDEX IF NOT EXISTS automation_jobs_due ON automation_scheduled_jobs(status,due_at)",
  ...dataSql,
];
