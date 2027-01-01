import { sql } from "drizzle-orm";
import {
  integer,
  primaryKey,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";
import { DatabaseConnection } from "@stream3/workflows/database";
import * as Effect from "effect/Effect";
import type {
  KickModerationHead,
  PlatformEvent,
  WebhookDeliveryClass,
} from "@stream3/contracts";

export const gatewayTenants = sqliteTable("gateway_tenants", {
  id: text().primaryKey(),
  status: text({ enum: ["active", "suspended"] }).notNull(),
  remoteEnabled: integer("remote_enabled", { mode: "boolean" }).notNull(),
  remoteExpiresAt: integer("remote_expires_at"),
});
export const gatewayHosts = sqliteTable("gateway_hosts", {
  id: text().primaryKey(),
  tenantId: text("tenant_id")
    .notNull()
    .references(() => gatewayTenants.id),
  credentialHash: text("credential_hash").notNull().unique(),
  enabled: integer({ mode: "boolean" }).notNull(),
});
export const kickAccounts = sqliteTable("kick_accounts", {
  verified: integer({ mode: "boolean" }).notNull().default(false),
  host: text().primaryKey(),
  account: text().notNull(),
});
export const kickEvents = sqliteTable(
  "kick_events",
  {
    host: text().notNull(),
    id: text().notNull(),
    event: text({ mode: "json" }).$type<PlatformEvent>().notNull(),
    received: integer().notNull(),
    delivery: text({ mode: "json" })
      .$type<Omit<KickModerationHead, "id" | "observedAt">>()
      .notNull(),
  },
  (table) => [primaryKey({ columns: [table.host, table.id] })],
);
export const pluginRelayEndpoints = sqliteTable("plugin_relay_endpoints", {
  id: text().primaryKey(),
  host: text().notNull(),
  sourceId: text("source_id").notNull(),
  provider: text({
    enum: ["kofi", "generic", "patreon", "fourthwall"],
  }).notNull(),
  revision: integer().notNull(),
  enabled: integer({ mode: "boolean" }).notNull(),
  chatOnlyTypes: text("chat_only_types", { mode: "json" })
    .$type<readonly string[]>()
    .notNull()
    .default([]),
  tokenDigest: text("token_digest").notNull(),
});
export const pluginRelayInbox = sqliteTable(
  "plugin_relay_inbox",
  {
    deliveryClass: text("delivery_class")
      .$type<WebhookDeliveryClass>()
      .notNull()
      .default("durable"),
    endpoint: text().notNull(),
    id: text().notNull(),
    event: text({ mode: "json" }).$type<PlatformEvent>().notNull(),
    received: integer().notNull(),
    bytes: integer().notNull(),
    revision: integer().notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.endpoint, table.id] })],
);
export const pluginRelayReceipts = sqliteTable(
  "plugin_relay_receipts",
  {
    deliveryClass: text("delivery_class")
      .$type<WebhookDeliveryClass>()
      .notNull()
      .default("durable"),
    endpoint: text().notNull(),
    id: text().notNull(),
    expired: integer({ mode: "boolean" }).notNull().default(false),
    fingerprint: text(),
    received: integer().notNull(),
  },
  (table) => [primaryKey({ columns: [table.endpoint, table.id] })],
);

/** Preserve existing gateway files; schema initialization belongs to persistence. */
export const initializeGateway = Effect.gen(function* () {
  const db = yield* DatabaseConnection;
  yield* db.transaction(() =>
    Effect.gen(function* () {
      for (const statement of [
        "CREATE TABLE IF NOT EXISTS gateway_tenants(id TEXT PRIMARY KEY,status TEXT NOT NULL,remote_enabled INTEGER NOT NULL,remote_expires_at INTEGER)",
        "CREATE TABLE IF NOT EXISTS gateway_hosts(id TEXT PRIMARY KEY,tenant_id TEXT NOT NULL REFERENCES gateway_tenants(id),credential_hash TEXT NOT NULL UNIQUE,enabled INTEGER NOT NULL)",
        "CREATE TABLE IF NOT EXISTS kick_accounts(host TEXT PRIMARY KEY, account TEXT,verified INTEGER NOT NULL DEFAULT 0)",
        "CREATE TABLE IF NOT EXISTS kick_events(host TEXT, id TEXT, event TEXT, received INTEGER, delivery TEXT NOT NULL, PRIMARY KEY(host,id))",
        "CREATE INDEX IF NOT EXISTS kick_delivery_order ON kick_events(host,received)",
        "CREATE INDEX IF NOT EXISTS kick_inbox_capacity ON kick_events(host,length(cast(event as blob)))",
        "CREATE TABLE IF NOT EXISTS plugin_relay_endpoints(id TEXT PRIMARY KEY,host TEXT NOT NULL,source_id TEXT NOT NULL,provider TEXT NOT NULL,revision INTEGER NOT NULL,enabled INTEGER NOT NULL,token_digest TEXT NOT NULL)",
        "CREATE TABLE IF NOT EXISTS plugin_relay_inbox(endpoint TEXT NOT NULL,id TEXT NOT NULL,event TEXT NOT NULL,received INTEGER NOT NULL,bytes INTEGER NOT NULL,revision INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(endpoint,id))",
        "CREATE INDEX IF NOT EXISTS plugin_delivery_order ON plugin_relay_inbox(endpoint,received)",
        "CREATE TABLE IF NOT EXISTS plugin_relay_receipts(endpoint TEXT NOT NULL,id TEXT NOT NULL,received INTEGER NOT NULL,PRIMARY KEY(endpoint,id))",
        "CREATE INDEX IF NOT EXISTS gateway_host_owner ON gateway_hosts(tenant_id)",
      ])
        yield* db.run(sql.raw(statement));
      // Older queues remain durable until Live explicitly confirms a terminal outcome.
      const additions = {
        plugin_relay_receipts: {
          fingerprint: "TEXT",
          expired: "INTEGER NOT NULL DEFAULT 0",
          delivery_class: "TEXT NOT NULL DEFAULT 'durable'",
        },
        plugin_relay_inbox: {
          delivery_class: "TEXT NOT NULL DEFAULT 'durable'",
        },
        plugin_relay_endpoints: {
          chat_only_types: "TEXT NOT NULL DEFAULT '[]'",
        },
      } as const;
      for (const [table, columns] of Object.entries(additions)) {
        const existing = yield* db.all<{ name: string }>(
          sql.raw(`PRAGMA table_info(${table})`),
        );
        for (const [name, definition] of Object.entries(columns))
          if (!existing.some((column) => column.name === name))
            yield* db.run(
              sql.raw(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`),
            );
      }
      yield* db.run(
        sql`CREATE INDEX IF NOT EXISTS plugin_display_expiry ON plugin_relay_receipts(received) WHERE delivery_class='display'`,
      );
      yield* db.run(
        sql`CREATE INDEX IF NOT EXISTS plugin_receipt_expiry ON plugin_relay_receipts(received)`,
      );
    }),
  );
  return db;
});
