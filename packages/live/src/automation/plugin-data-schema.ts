import {
  integer,
  primaryKey,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";
import type { ViewerTask } from "./viewer-work.ts";
import type { CollectionModel, DataCommand } from "@stream3/contracts";
export const models = sqliteTable("automation_collection_models", {
  collection: text().primaryKey(),
  model: text({ mode: "json" }).$type<CollectionModel>(),
});
export const dataJobs = sqliteTable(
  "automation_collection_batches",
  {
    collection: text().notNull(),
    jobId: text("job_id").notNull(),
    mode: text().notNull(),
    scope: text().notNull(),
    status: text().$type<"running" | "cancelled" | "completed">().notNull(),
    revision: integer().notNull(),
    cursor: text().notNull(),
    total: integer().notNull(),
    processed: integer().notNull(),
    changed: integer().notNull(),
    conflicts: integer().notNull(),
    migration: text({ mode: "json" }).$type<
      DataCommand<"collection-batch">["migration"]
    >(),
  },
  (t) => [primaryKey({ columns: [t.collection, t.jobId] })],
);
export const viewerWork = sqliteTable("automation_viewer_work", {
  ticket: integer().primaryKey({ autoIncrement: true }),
  collection: text().notNull(),
  jobId: text("job_id").notNull(),
  task: text({ mode: "json" }).$type<ViewerTask>(),
  failure: text(),
  turn: integer().notNull(),
});
export const dataSql = [
  "CREATE TABLE IF NOT EXISTS automation_collection_generations(collection TEXT PRIMARY KEY,generation INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS automation_app_balances(app TEXT NOT NULL,definition TEXT NOT NULL,PRIMARY KEY(app,definition))",
  "CREATE TABLE IF NOT EXISTS automation_audience_snapshots(id TEXT PRIMARY KEY,scope TEXT NOT NULL,created INTEGER NOT NULL,total INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS audience_by_selection ON automation_audience_snapshots(scope,created)",
  "CREATE TABLE IF NOT EXISTS automation_audience_rows(snapshot TEXT NOT NULL REFERENCES automation_audience_snapshots(id) ON DELETE CASCADE,user_id TEXT NOT NULL,login TEXT NOT NULL,name TEXT NOT NULL,observed INTEGER NOT NULL,role TEXT NOT NULL,subscriber INTEGER,PRIMARY KEY(snapshot,user_id))",
  "CREATE TABLE IF NOT EXISTS automation_collection_models(collection TEXT PRIMARY KEY,model TEXT)",
  "CREATE TABLE IF NOT EXISTS automation_collection_usage(collection TEXT PRIMARY KEY,entries INTEGER NOT NULL,bytes INTEGER NOT NULL)",
  "INSERT OR IGNORE INTO automation_collection_usage SELECT collection,count(*),sum(bytes) FROM automation_collection_entries WHERE collection NOT IN (SELECT collection FROM automation_collection_usage) GROUP BY collection",
  "CREATE TRIGGER IF NOT EXISTS collection_usage_insert AFTER INSERT ON automation_collection_entries BEGIN INSERT INTO automation_collection_usage VALUES(NEW.collection,1,NEW.bytes) ON CONFLICT(collection) DO UPDATE SET entries=entries+1,bytes=bytes+NEW.bytes; END",
  "CREATE TRIGGER IF NOT EXISTS collection_usage_update AFTER UPDATE OF bytes ON automation_collection_entries BEGIN UPDATE automation_collection_usage SET bytes=bytes+NEW.bytes-OLD.bytes WHERE collection=NEW.collection; END",
  "CREATE TRIGGER IF NOT EXISTS collection_usage_delete AFTER DELETE ON automation_collection_entries BEGIN UPDATE automation_collection_usage SET entries=entries-1,bytes=bytes-OLD.bytes WHERE collection=OLD.collection; END",
  "CREATE TABLE IF NOT EXISTS automation_collection_lookup(collection TEXT NOT NULL,field TEXT NOT NULL,key TEXT NOT NULL,scalar NOT NULL,distinct_value INTEGER NOT NULL,PRIMARY KEY(collection,key,field),FOREIGN KEY(collection,key) REFERENCES automation_collection_entries(collection,key) ON DELETE CASCADE)",
  "CREATE INDEX IF NOT EXISTS collection_index_order ON automation_collection_lookup(collection,field,scalar,key)",
  "CREATE INDEX IF NOT EXISTS collection_index_desc ON automation_collection_lookup(collection,field,scalar DESC,key)",
  "CREATE UNIQUE INDEX IF NOT EXISTS collection_unique_value ON automation_collection_lookup(collection,field,scalar) WHERE distinct_value=1",
  "CREATE TABLE IF NOT EXISTS automation_collection_expiry(collection TEXT NOT NULL,key TEXT NOT NULL,expires INTEGER NOT NULL,PRIMARY KEY(collection,key),FOREIGN KEY(collection,key) REFERENCES automation_collection_entries(collection,key) ON DELETE CASCADE)",
  "CREATE INDEX IF NOT EXISTS collection_expiry_deadline ON automation_collection_expiry(expires,collection,key)",
  "CREATE TABLE IF NOT EXISTS automation_collection_batches(collection TEXT NOT NULL,job_id TEXT NOT NULL,mode TEXT NOT NULL,scope TEXT NOT NULL,status TEXT NOT NULL,revision INTEGER NOT NULL,cursor TEXT NOT NULL,total INTEGER NOT NULL,processed INTEGER NOT NULL,changed INTEGER NOT NULL,conflicts INTEGER NOT NULL,migration TEXT,PRIMARY KEY(collection,job_id))",
  "CREATE TABLE IF NOT EXISTS automation_viewer_work(ticket INTEGER PRIMARY KEY AUTOINCREMENT,collection TEXT NOT NULL,job_id TEXT NOT NULL,task TEXT,failure TEXT,turn INTEGER NOT NULL,UNIQUE(collection,job_id),FOREIGN KEY(collection,job_id) REFERENCES automation_collection_batches(collection,job_id) ON DELETE CASCADE)",
  "CREATE TABLE IF NOT EXISTS automation_collection_last_pages(collection TEXT NOT NULL,job_id TEXT NOT NULL,conflicts TEXT NOT NULL,entries TEXT NOT NULL,PRIMARY KEY(collection,job_id),FOREIGN KEY(collection,job_id) REFERENCES automation_collection_batches(collection,job_id) ON DELETE CASCADE)",
  "CREATE TABLE IF NOT EXISTS automation_collection_targets(collection TEXT NOT NULL,job_id TEXT NOT NULL,key TEXT NOT NULL,revision TEXT NOT NULL,value TEXT,PRIMARY KEY(collection,job_id,key),FOREIGN KEY(collection,job_id) REFERENCES automation_collection_batches(collection,job_id) ON DELETE CASCADE)",
];
