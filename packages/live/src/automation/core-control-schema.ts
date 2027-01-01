import {
  integer,
  sqliteTable,
  text,
  primaryKey,
} from "drizzle-orm/sqlite-core";
import { automationDefinitions } from "../event-schema.ts";
import { automationRuns } from "./schema.ts";
export type CoreRuntimeOverride = {
  enabled?: boolean;
  version: number;
  intervals: Record<string, number>;
  durations: Record<string, { global?: number; users?: number }>;
  steps: Record<string, { enabled?: boolean; weight?: number }>;
  triggers: Record<string, boolean>;
};
/** An override is valid only for the explicitly published revision it targeted. */
export const coreControlOverrides = sqliteTable("automation_core_overrides", {
  actionId: text("action_id")
    .primaryKey()
    .references(() => automationDefinitions.id, { onDelete: "cascade" }),
  revision: integer().notNull(),
  json: text({ mode: "json" }).$type<CoreRuntimeOverride>().notNull(),
});
export const coreQueueOrder = sqliteTable("automation_core_queue_order", {
  runId: text("run_id")
    .primaryKey()
    .references(() => automationRuns.id, { onDelete: "cascade" }),
  rank: integer().notNull(),
  forced: integer({ mode: "boolean" }).notNull(),
});

export const commandCounters = sqliteTable(
  "automation_command_counters",
  {
    actionId: text("action_id")
      .notNull()
      .references(() => automationDefinitions.id, { onDelete: "cascade" }),
    triggerId: text("trigger_id").notNull(),
    provider: text().notNull(),
    userId: text("user_id").notNull(),
    total: integer().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.actionId, t.triggerId, t.provider, t.userId] }),
  ],
);
