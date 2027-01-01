import {
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import type { TwitchRewardBaselineSettings } from "@stream3/contracts";
export const rewardBaselines = sqliteTable(
  "twitch_reward_baselines",
  {
    id: text().primaryKey(),
    revision: integer().notNull(),
    schemaVersion: integer("schema_version").notNull(),
    provenance: text().$type<"explicit-provider-capture">().notNull(),
    capturedAt: integer("captured_at").notNull(),
    accountId: text("account_id").notNull(),
    clientId: text("client_id").notNull(),
    rewardId: text("reward_id").notNull(),
    settings: text({ mode: "json" })
      .$type<TwitchRewardBaselineSettings>()
      .notNull(),
  },
  (table) => [
    uniqueIndex("twitch_reward_baselines_identity").on(
      table.accountId,
      table.clientId,
      table.rewardId,
    ),
  ],
);
