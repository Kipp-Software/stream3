import {
  integer,
  sqliteTable,
  text,
  primaryKey,
} from "drizzle-orm/sqlite-core";
export const integrationConnections = sqliteTable("integration_connections", {
  id: text().primaryKey(),
  accountId: text("account_id").notNull(),
  enabled: integer({ mode: "boolean" }).notNull(),
  revision: integer().notNull(),
  secretRef: text("secret_ref"),
});

export const discordConnectionNames = sqliteTable("discord_connection_names", {
  connectionId: text("connection_id")
    .primaryKey()
    .references(() => integrationConnections.id, { onDelete: "cascade" }),
  name: text().notNull(),
});

export const discordRevisionSequence = sqliteTable(
  "discord_revision_sequence",
  {
    slot: integer().primaryKey(),
    revision: integer().notNull(),
  },
);

export const streamlabsWheelConnection = sqliteTable(
  "streamlabs_wheel_connection",
  {
    id: text().primaryKey(),
    accountId: text("account_id").notNull(),
    name: text().notNull(),
    revision: integer().notNull(),
    secretRef: text("secret_ref"),
    expiresAt: integer("expires_at"),
    authorized: integer({ mode: "boolean" }).notNull(),
  },
);

export const joystickTipCounters = sqliteTable(
  "joystick_tip_counters",
  {
    channelId: text("channel_id").notNull(),
    by: text("match_by").notNull(),
    key: text("item_key").notNull(),
    viewer: text().notNull(),
    total: integer().notNull(),
    tokens: integer().notNull(),
  },
  (row) => [
    primaryKey({ columns: [row.channelId, row.by, row.key, row.viewer] }),
  ],
);

// Only one active gateway. Lifecycle transitions clear the three baselines.
export const joystickCounts = sqliteTable("joystick_counts", {
  metric: text().primaryKey(),
  channelId: text("channel_id").notNull(),
  value: integer().notNull(),
  observedAt: integer("observed_at").notNull(),
});
