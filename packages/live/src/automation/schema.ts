import {
  integer,
  primaryKey,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";
import type {
  AutomationRun,
  AutomationQueue,
  AutomationValue,
  AutomationRuntimeFields,
  AutomationQuoteMetadata,
  AutomationShowModes,
} from "@stream3/contracts";

export const automationRuns = sqliteTable("automation_runs", {
  id: text().primaryKey(),
  status: text().$type<AutomationRun["status"]>().notNull(),
  queue: text().notNull(),
  created: integer().notNull(),
  // Immutable admission snapshot; mutable lifecycle and traces have separate owners.
  json: text({ mode: "json" }).$type<AutomationRun>().notNull(),
  progress: text({ mode: "json" })
    .$type<
      Partial<
        Pick<
          AutomationRun,
          | "updatedAt"
          | "startedAt"
          | "finishedAt"
          | "cancelRequested"
          | "completionReason"
          | "broadcastDependency"
          | "checkpoint"
          | "result"
        > & { error: string }
      >
    >()
    .notNull()
    .default({}),
});
export const automationRunSteps = sqliteTable(
  "automation_run_steps",
  {
    runId: text("run_id")
      .notNull()
      .references(() => automationRuns.id, { onDelete: "cascade" }),
    index: integer().notNull(),
    json: text({ mode: "json" })
      .$type<AutomationRun["log"][number]>()
      .notNull(),
  },
  (t) => [primaryKey({ columns: [t.runId, t.index] })],
);
export const automationQuotes = sqliteTable("automation_quotes", {
  id: integer().primaryKey({ autoIncrement: true }),
  text: text().notNull(),
  author: text().notNull(),
  revision: integer().notNull(),
  createdAt: integer("created_at").notNull(),
});
export const automationQuoteMetadata = sqliteTable(
  "automation_quote_metadata",
  {
    quoteId: integer("quote_id")
      .primaryKey()
      .references(() => automationQuotes.id, { onDelete: "cascade" }),
    json: text({ mode: "json" }).$type<AutomationQuoteMetadata>().notNull(),
  },
);
export const automationAdmissions = sqliteTable("automation_admissions", {
  id: text().primaryKey(),
  at: integer().notNull(),
  automationId: text("automation_id").notNull(),
  inputId: text("input_id").notNull(),
  source: text().notNull(),
  reason: text().notNull(),
  runId: text("run_id"),
});
export const automationReceipts = sqliteTable("automation_receipts", {
  id: text().primaryKey(),
  created: integer().notNull(),
  runId: text("run_id"),
});
export const automationQueues = sqliteTable("automation_queues", {
  name: text().primaryKey(),
  json: text({ mode: "json" }).$type<AutomationQueue>().notNull(),
});
export const automationBroadcast = sqliteTable("automation_broadcast", {
  slot: integer().primaryKey(),
  id: text().notNull(),
});
export const automationValueVersions = sqliteTable(
  "automation_value_versions",
  {
    scope: text().notNull(),
    key: text().notNull(),
    mutationId: text("mutation_id").notNull(),
    writer: text(),
  },
  (t) => [primaryKey({ columns: [t.scope, t.key] })],
);
export const automationValues = sqliteTable(
  "automation_values",
  {
    scope: text().notNull(),
    key: text().notNull(),
    value: text({ mode: "json" }).$type<AutomationValue>().notNull(),
  },
  (t) => [primaryKey({ columns: [t.scope, t.key] })],
);
export const automationClocks = sqliteTable("automation_clocks", {
  id: text().primaryKey(),
  time: integer().notNull(),
});

export const audioAssets = sqliteTable("audio_assets", {
  id: text().primaryKey(),
  name: text().notNull(),
  mime: text().notNull(),
  bytes: integer().notNull(),
  hash: text().notNull().unique(),
});

export const archivedAudioAssets = sqliteTable("archived_audio_assets", {
  id: text()
    .primaryKey()
    .references(() => audioAssets.id, { onDelete: "cascade" }),
});

/** Consumed rows remain until expiry to make an emitting step idempotent. */
export const automationSignals = sqliteTable("automation_signals", {
  id: text().primaryKey(),
  name: text().notNull(),
  correlation: text().notNull(),
  created: integer().notNull(),
  expires: integer().notNull(),
  fields: text({ mode: "json" }).$type<AutomationRuntimeFields>().notNull(),
  bytes: integer().notNull(),
  consumedBy: text("consumed_by"),
});

export const automationShowModes = sqliteTable("automation_show_modes", {
  id: text().primaryKey(),
  json: text({ mode: "json" }).$type<AutomationShowModes>().notNull(),
});
