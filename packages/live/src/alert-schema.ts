import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import type { AlertPresentation } from "@stream3/contracts";

export const alertPlaybackControl = sqliteTable("alert_playback_control", {
  id: integer().primaryKey(),
  pausedAt: integer("paused_at"),
  clearedThrough: integer("cleared_through").notNull().default(0),
});
export const alertDeliveries = sqliteTable("alert_deliveries", {
  sequence: integer().primaryKey({ autoIncrement: true }),
  id: text().notNull().unique(),
  overlayId: text("overlay_id").notNull(),
  layerId: text("layer_id").notNull(),
  payload: text({ mode: "json" })
    .$type<Omit<AlertPresentation, "startedAt">>()
    .notNull(),
  bytes: integer().notNull(),
  startedAt: integer("started_at"),
});
export const alertDeliveryHistory = sqliteTable("alert_delivery_history", {
  sequence: integer().primaryKey(),
  id: text().notNull(),
  overlayId: text("overlay_id").notNull(),
  layerId: text("layer_id").notNull(),
  outcome: text({
    enum: ["completed", "interrupted", "cleared", "retired"],
  }).notNull(),
  finishedAt: integer("finished_at").notNull(),
});
