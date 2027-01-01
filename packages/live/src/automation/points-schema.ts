import type { WorkApproval } from "./managed-work.ts";
import {
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";
import type { AccountProvider } from "@stream3/contracts";
import { userGroups } from "../user-groups-schema.ts";
export const pointsDefinitions = sqliteTable("points_definitions", {
  name: text().primaryKey(),
  initialBalance: integer("initial_balance").notNull(),
  revision: integer().notNull(),
});
export const pointsBalances = sqliteTable(
  "points_balances",
  {
    definition: text()
      .notNull()
      .references(() => pointsDefinitions.name, { onDelete: "cascade" }),
    platform: text().$type<AccountProvider>().notNull(),
    userId: text("user_id").notNull(),
    balance: integer().notNull(),
    multiplier: real().notNull().default(1),
  },
  (table) => [
    primaryKey({ columns: [table.definition, table.platform, table.userId] }),
  ],
);
export const pointsGroupMultipliers = sqliteTable(
  "points_group_multipliers",
  {
    definition: text()
      .notNull()
      .references(() => pointsDefinitions.name, { onDelete: "cascade" }),
    groupId: text("group_id")
      .notNull()
      .references(() => userGroups.id, { onDelete: "cascade" }),
    multiplier: real().notNull(),
  },
  (table) => [primaryKey({ columns: [table.definition, table.groupId] })],
);
/** Durable business-operation deduplication; never expires on balance reset/delete. */
export const pointsAwards = sqliteTable(
  "points_awards",
  {
    definition: text()
      .notNull()
      .references(() => pointsDefinitions.name, { onDelete: "cascade" }),
    awardId: text("award_id").notNull(),
    platform: text().$type<AccountProvider>().notNull(),
    userId: text("user_id").notNull(),
    amount: integer().notNull(),
    useMultipliers: integer("use_multipliers", { mode: "boolean" }).notNull(),
    awardedAmount: integer("awarded_amount").notNull(),
    balance: integer().notNull(),
  },
  (table) => [primaryKey({ columns: [table.definition, table.awardId] })],
);
/** Successful debits retain their identity across resets, deletion and restart. */
export const pointsSpends = sqliteTable(
  "points_spends",
  {
    definition: text()
      .notNull()
      .references(() => pointsDefinitions.name, { onDelete: "cascade" }),
    spendId: text("spend_id").notNull(),
    platform: text().$type<AccountProvider>().notNull(),
    userId: text("user_id").notNull(),
    amount: integer().notNull(),
    balance: integer().notNull(),
  },
  (table) => [primaryKey({ columns: [table.definition, table.spendId] })],
);
export const pointsReservations = sqliteTable(
  "points_reservations",
  {
    definition: text()
      .notNull()
      .references(() => pointsDefinitions.name, { onDelete: "cascade" }),
    appId: text("app_id").notNull(),
    transactionId: text("transaction_id").notNull(),
    platform: text().$type<AccountProvider>().notNull(),
    userId: text("user_id").notNull(),
    amount: integer().notNull(),
    balance: integer().notNull(),
    status: text()
      .$type<"reserved" | "committed" | "refunded" | "insufficient">()
      .notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.definition, table.appId, table.transactionId],
    }),
  ],
);
export const payoutJobs = sqliteTable("points_payout_jobs", {
  id: integer().primaryKey({ autoIncrement: true }),
  definition: text().notNull(),
  platform: text().$type<AccountProvider>().notNull(),
  jobId: text("job_id").notNull(),
  request: text().notNull(),
  preview: text().notNull(),
  amount: integer().notNull(),
  useMultipliers: integer("use_multipliers", { mode: "boolean" }).notNull(),
  plannedPoints: text("planned_points").notNull(),
  appliedPoints: text("applied_points").notNull(),
  conflicts: integer().notNull(),
  asOf: integer("as_of").notNull(),
  status: text()
    .$type<"review" | "running" | "completed" | "cancelled" | "conflict">()
    .notNull(),
  total: integer().notNull(),
  applied: integer().notNull(),
  approval: text({ mode: "json" }).$type<WorkApproval>(),
  failure: text(),
  transactionId: text("tx"),
  turn: integer().notNull(),
});
export const payoutPages = sqliteTable(
  "points_payout_pages",
  {
    job: integer()
      .notNull()
      .references(() => payoutJobs.id, { onDelete: "cascade" }),
    start: integer().notNull(),
    preview: text().notNull(),
    transactionId: text("tx").notNull(),
    recipients: text({ mode: "json" }).$type<string[]>().notNull(),
  },
  (t) => [primaryKey({ columns: [t.job, t.start] })],
);

export const pointsSchemaSql = [
  "CREATE TABLE IF NOT EXISTS points_stream_awards(definition TEXT NOT NULL,award_id TEXT NOT NULL,stream_id TEXT NOT NULL,policy TEXT NOT NULL,platform TEXT NOT NULL,user_id TEXT NOT NULL,amount INTEGER NOT NULL,PRIMARY KEY(definition,award_id))",
  "CREATE INDEX IF NOT EXISTS stream_awards_total ON points_stream_awards(definition,stream_id,platform,user_id,amount)",
  "CREATE TABLE IF NOT EXISTS points_reservations(definition TEXT NOT NULL REFERENCES points_definitions(name) ON DELETE CASCADE,app_id TEXT NOT NULL,transaction_id TEXT NOT NULL,platform TEXT NOT NULL,user_id TEXT NOT NULL,amount INTEGER NOT NULL,balance INTEGER NOT NULL,status TEXT NOT NULL,PRIMARY KEY(definition,app_id,transaction_id))",
  "CREATE INDEX IF NOT EXISTS pending_reservations ON points_reservations(definition,platform,user_id) WHERE status='reserved'",
  "CREATE TABLE IF NOT EXISTS points_spends(definition TEXT NOT NULL REFERENCES points_definitions(name) ON DELETE CASCADE,spend_id TEXT NOT NULL,platform TEXT NOT NULL,user_id TEXT NOT NULL,amount INTEGER NOT NULL,balance INTEGER NOT NULL,PRIMARY KEY(definition,spend_id))",
  "CREATE TABLE IF NOT EXISTS points_awards(definition TEXT NOT NULL REFERENCES points_definitions(name) ON DELETE CASCADE,award_id TEXT NOT NULL,platform TEXT NOT NULL,user_id TEXT NOT NULL,amount INTEGER NOT NULL,use_multipliers INTEGER NOT NULL,awarded_amount INTEGER NOT NULL,balance INTEGER NOT NULL,PRIMARY KEY(definition,award_id))",
  "CREATE TABLE IF NOT EXISTS points_definitions(name TEXT PRIMARY KEY,initial_balance INTEGER NOT NULL,revision INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS points_balances(definition TEXT NOT NULL REFERENCES points_definitions(name) ON DELETE CASCADE,platform TEXT NOT NULL,user_id TEXT NOT NULL,balance INTEGER NOT NULL,multiplier REAL NOT NULL DEFAULT 1,PRIMARY KEY(definition,platform,user_id))",
  "CREATE TABLE IF NOT EXISTS points_payout_jobs(id INTEGER PRIMARY KEY AUTOINCREMENT,definition TEXT NOT NULL REFERENCES points_definitions(name),platform TEXT NOT NULL,job_id TEXT NOT NULL,request TEXT NOT NULL,preview TEXT NOT NULL,amount INTEGER NOT NULL,use_multipliers INTEGER NOT NULL,planned_points TEXT NOT NULL,applied_points TEXT NOT NULL,conflicts INTEGER NOT NULL,as_of INTEGER NOT NULL,status TEXT NOT NULL,total INTEGER NOT NULL,applied INTEGER NOT NULL,approval TEXT,failure TEXT,tx TEXT,turn INTEGER NOT NULL,UNIQUE(definition,platform,job_id))",
  "CREATE INDEX IF NOT EXISTS points_payout_turn ON points_payout_jobs(status,turn,id)",
  "CREATE TABLE IF NOT EXISTS points_payout_pages(job INTEGER NOT NULL REFERENCES points_payout_jobs(id) ON DELETE CASCADE,start INTEGER NOT NULL,preview TEXT NOT NULL,tx TEXT NOT NULL,recipients TEXT NOT NULL,PRIMARY KEY(job,start)) WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS points_bulk_updates(definition TEXT NOT NULL REFERENCES points_definitions(name),tx TEXT NOT NULL,request TEXT NOT NULL,preview TEXT NOT NULL,PRIMARY KEY(definition,tx)) WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS points_bulk_receipts(definition TEXT NOT NULL,tx TEXT NOT NULL,platform TEXT NOT NULL,user_id TEXT NOT NULL,prior INTEGER NOT NULL,delta INTEGER NOT NULL,balance INTEGER NOT NULL,PRIMARY KEY(definition,tx,user_id),FOREIGN KEY(definition,tx) REFERENCES points_bulk_updates(definition,tx)) WITHOUT ROWID",
  "CREATE INDEX IF NOT EXISTS points_bulk_by_viewer ON points_bulk_receipts(definition,platform,user_id,tx)",
  "CREATE INDEX IF NOT EXISTS points_by_cutoff ON points_balances(definition,platform,balance DESC,user_id)",
  "CREATE TABLE IF NOT EXISTS points_versions(definition TEXT NOT NULL, platform TEXT NOT NULL, version INTEGER NOT NULL,PRIMARY KEY(definition,platform)) WITHOUT ROWID",
  ...(["insert", "update", "delete"] as const).map((change) => {
    const row = change === "delete" ? "old" : "new";
    return `CREATE TRIGGER IF NOT EXISTS points_version_${change} AFTER ${change} ON points_balances BEGIN
    INSERT INTO points_versions(definition,platform,version) VALUES(${row}.definition,${row}.platform,1)
    ON CONFLICT(definition,platform) DO UPDATE SET version=version+1;
    END`;
  }),
  "CREATE INDEX IF NOT EXISTS awards_by_viewer ON points_awards(definition,platform,user_id,award_id)",
  "CREATE INDEX IF NOT EXISTS spends_by_viewer ON points_spends(definition,platform,user_id,spend_id)",
  "CREATE INDEX IF NOT EXISTS holds_by_viewer ON points_reservations(definition,platform,user_id,app_id,transaction_id)",
  "CREATE INDEX IF NOT EXISTS balances_ranked ON points_balances(definition,balance DESC,platform,user_id)",
  "CREATE TABLE IF NOT EXISTS points_group_multipliers(definition TEXT NOT NULL REFERENCES points_definitions(name) ON DELETE CASCADE,group_id TEXT NOT NULL REFERENCES user_groups(id) ON DELETE CASCADE,multiplier REAL NOT NULL,PRIMARY KEY(definition,group_id))",
];
