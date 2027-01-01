import {
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import type { RewardCounterProvider } from "@stream3/contracts";
export const rewardGroups = sqliteTable(
  "twitch_reward_groups",
  {
    id: text().primaryKey(),
    revision: integer().notNull(),
    provider: text().$type<RewardCounterProvider>().notNull().default("twitch"),
    accountId: text("account_id").notNull(),
    clientId: text("client_id").notNull(),
    name: text().notNull(),
  },
  (table) => [
    uniqueIndex("twitch_reward_groups_name").on(
      table.provider,
      table.accountId,
      table.clientId,
      table.name,
    ),
  ],
);
export const rewardGroupMembers = sqliteTable(
  "twitch_reward_group_members",
  {
    groupId: text("group_id")
      .notNull()
      .references(() => rewardGroups.id, { onDelete: "cascade" }),
    provider: text().$type<RewardCounterProvider>().notNull().default("twitch"),
    accountId: text("account_id").notNull(),
    clientId: text("client_id").notNull(),
    rewardId: text("reward_id").notNull(),
    position: integer().notNull(),
  },
  (table) => [
    uniqueIndex("twitch_reward_group_members_identity").on(
      table.provider,
      table.accountId,
      table.clientId,
      table.rewardId,
    ),
    uniqueIndex("twitch_reward_group_members_position").on(
      table.groupId,
      table.position,
    ),
  ],
);
