import type { MidiConfiguration } from "@stream3/contracts";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { devices } from "../remote/schema.ts";
export const automationControls = sqliteTable("automation_controls", {
  id: text().primaryKey(),
  name: text().notNull(),
  hash: text().notNull().unique(),
  actionIds: text("action_ids", { mode: "json" }).$type<string[]>().notNull(),
  createdAt: integer("created_at").notNull(),
});

export const automationHotkeys = sqliteTable("automation_hotkeys", {
  automationId: text("automation_id").primaryKey(),
  accelerator: text().notNull().unique(),
});

export const automationDeviceGrants = sqliteTable("automation_device_grants", {
  deviceId: text("device_id")
    .primaryKey()
    .references(() => devices.id, { onDelete: "cascade" }),
  actionIds: text("action_ids", { mode: "json" }).$type<string[]>().notNull(),
});

export const automationMidi = sqliteTable("automation_midi", {
  id: integer().primaryKey(),
  revision: integer().notNull(),
  json: text({ mode: "json" }).$type<MidiConfiguration>().notNull(),
});
