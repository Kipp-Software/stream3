import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";
import type { TwitchModeratorRestorationJob } from "@stream3/contracts";

export const moderatorRestorations = sqliteTable(
  "twitch_moderator_restorations",
  {
    id: text().primaryKey(),
    revision: integer().notNull(),
    accountId: text("account_id").notNull(),
    targetId: text("target_id").notNull(),
    targetLogin: text("target_login"),
    duration: integer().notNull(),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
    timeoutCreatedAt: integer("timeout_created_at"),
    endsAt: integer("ends_at"),
    nextCheckAt: integer("next_check_at"),
    phase: text().$type<TwitchModeratorRestorationJob["phase"]>().notNull(),
    reasonCode:
      text("reason_code").$type<TwitchModeratorRestorationJob["reasonCode"]>(),
    uncertainStage:
      text("uncertain_stage").$type<
        TwitchModeratorRestorationJob["uncertainStage"]
      >(),
    lastAttemptId: text("attempt_id"),
    supersededBy: text("superseded_by"),
  },
  (table) => [
    uniqueIndex("twitch_moderator_restorations_current")
      .on(table.accountId, table.targetId)
      .where(
        sql`${table.phase} NOT IN ('restored','failed','superseded','abandoned')`,
      ),
    index("twitch_moderator_restorations_due").on(
      table.phase,
      table.nextCheckAt,
    ),
  ],
);
