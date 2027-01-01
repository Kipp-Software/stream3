import type {
  RewardCounterProvider,
  TwitchRewardBaselineSettings,
} from "@stream3/contracts";
import {
  integer,
  primaryKey,
  index,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
export const twitchRewardPolicies = sqliteTable(
  "twitch_reward_policies",
  {
    accountId: text("account_id").notNull(),
    rewardId: text("reward_id").notNull(),
    policy: text({ mode: "json" })
      .$type<
        Pick<
          NonNullable<TwitchRewardBaselineSettings["local"]>,
          "subscriberOnly" | "bypassQueue"
        >
      >()
      .notNull(),
  },
  (table) => [primaryKey({ columns: [table.accountId, table.rewardId] })],
);
export const rewardCounters = sqliteTable(
  "twitch_reward_counters",
  {
    id: text().primaryKey(),
    revision: integer().notNull(),
    provider: text().$type<RewardCounterProvider>().notNull().default("twitch"),
    accountId: text("account_id").notNull(),
    rewardId: text("reward_id").notNull(),
    persistTotal: integer("persist_total", { mode: "boolean" }).notNull(),
    persistUsers: integer("persist_users", { mode: "boolean" }).notNull(),
    totalEpoch: integer("total_epoch").notNull(),
    userEpoch: integer("user_epoch").notNull(),
    total: integer().notNull(),
  },
  (table) => [
    uniqueIndex("twitch_reward_counters_identity").on(
      table.provider,
      table.accountId,
      table.rewardId,
    ),
  ],
);
export const rewardCounterUsers = sqliteTable(
  "twitch_reward_counter_users",
  {
    counterId: text("counter_id")
      .notNull()
      .references(() => rewardCounters.id, { onDelete: "cascade" }),
    epoch: integer().notNull(),
    userId: text("user_id").notNull(),
    count: integer().notNull(),
  },
  (table) => [
    uniqueIndex("twitch_reward_counter_users_identity").on(
      table.counterId,
      table.epoch,
      table.userId,
    ),
  ],
);

/** Bounded receipts deduplicate Kick status changes and Twitch custom power-up redeliveries. */
export const rewardCounterObservations = sqliteTable(
  "reward_counter_observations",
  {
    provider: text().$type<RewardCounterProvider>().notNull(),
    accountId: text("account_id").notNull(),
    redemptionId: text("redemption_id").notNull(),
    rewardId: text("reward_id").notNull(),
    userId: text("user_id").notNull(),
    counter: integer().notNull(),
    userCounter: integer("user_counter").notNull(),
    received: integer().notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.provider, table.accountId, table.redemptionId],
    }),
    index("reward_counter_observations_received").on(table.received),
  ],
);
