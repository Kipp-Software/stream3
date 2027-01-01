import {
  foreignKey,
  check,
  integer,
  primaryKey,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";
import type { ViewerQuery } from "@stream3/contracts";

export const observedUserAccounts = sqliteTable(
  "observed_user_accounts",
  {
    platform: text().$type<ViewerQuery["platform"]>().notNull(),
    accountId: text("account_id").notNull(),
    epoch: text().notNull(),
  },
  (table) => [primaryKey({ columns: [table.platform, table.accountId] })],
);
export const observedKnownUsers = sqliteTable(
  "observed_known_users",
  {
    platform: text().$type<ViewerQuery["platform"]>().notNull(),
    accountId: text("account_id").notNull(),
    userId: text("user_id").notNull(),
    login: text(),
    name: text(),
    lastActiveAt: integer("last_active_at").notNull(),
    previousActiveAt: integer("previous_active_at"),
    role: integer().$type<1 | 2 | 3 | 4>(),
    isSubscribed: integer("is_subscribed", { mode: "boolean" }),
  },
  (table) => [
    primaryKey({ columns: [table.platform, table.accountId, table.userId] }),
    check(
      "observed_required_identity",
      sql`${table.platform} NOT IN ('kick','twitch') OR (${table.login} IS NOT NULL AND ${table.name} IS NOT NULL)`,
    ),
    foreignKey({
      columns: [table.platform, table.accountId],
      foreignColumns: [
        observedUserAccounts.platform,
        observedUserAccounts.accountId,
      ],
    }).onDelete("cascade"),
  ],
);
