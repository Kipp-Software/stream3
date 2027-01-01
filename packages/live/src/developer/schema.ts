import {
  integer,
  sqliteTable,
  text,
  primaryKey,
} from "drizzle-orm/sqlite-core";
import type {
  DeveloperConfiguration,
  DeveloperAccess,
  DeveloperEventGrants,
  DeveloperEvent,
  CompanionFeed,
  JsonValue,
} from "@stream3/contracts";
export const developerGrants = sqliteTable("developer_grants", {
  id: text().primaryKey(),
  name: text().notNull(),
  hash: text().notNull().unique(),
  actionIds: text("action_ids", { mode: "json" }).$type<string[]>().notNull(),
  events: text({ mode: "json" })
    .$type<DeveloperEventGrants>()
    .notNull()
    .default({ actionIds: [], variables: [] }),
  access: text({ mode: "json" })
    .$type<DeveloperAccess>()
    .notNull()
    .default({ variables: [], operations: [] }),
  transport: text().$type<"http" | "websocket" | "udp">().notNull(),
  expiresAt: integer("expires_at").notNull(),
  createdAt: integer("created_at").notNull(),
});
export const companions = sqliteTable("developer_companions", {
  grantId: text("grant_id").primaryKey(),
  installationId: text("installation_id").notNull().unique(),
  feeds: text({ mode: "json" }).$type<readonly CompanionFeed[]>().notNull(),
  startSequence: integer("start_sequence").notNull(),
  lastSeenAt: integer("last_seen_at"),
  testRequestedAt: integer("test_requested_at"),
  testPassedAt: integer("test_passed_at"),
  acknowledged: integer().notNull().default(0),
  expired: integer().notNull().default(0),
  exhausted: integer().notNull().default(0),
  ackId: text("ack_id"),
  ackLease: text("ack_lease"),
});
export const companionCommands = sqliteTable("companion_commands", {
  sequence: integer().primaryKey(),
  grantId: text("grant_id").notNull(),
  id: text().notNull().unique(),
  feed: text().notNull(),
  payload: text({ mode: "json" }).$type<JsonValue>().notNull(),
  createdAt: integer("created_at").notNull(),
  expiresAt: integer("expires_at").notNull(),
  attempt: integer().notNull().default(0),
  lease: text(),
  leaseUntil: integer("lease_until").notNull().default(0),
});
export const developerReceipts = sqliteTable(
  "developer_receipts",
  {
    principal: text().notNull(),
    requestId: text("request_id").notNull(),
    fingerprint: text().notNull(),
    runId: text("run_id"),
    acceptedAt: integer("accepted_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.principal, t.requestId] })],
);
export const developerSettings = sqliteTable("developer_settings", {
  id: integer().primaryKey(),
  json: text({ mode: "json" }).$type<DeveloperConfiguration>().notNull(),
});

export const developerEventState = sqliteTable("developer_event_state", {
  id: integer().primaryKey(),
  epoch: text().notNull(),
  head: integer().notNull(),
  floor: integer().notNull(),
  bytes: integer().notNull(),
});
export const developerEvents = sqliteTable("developer_events", {
  sequence: integer().primaryKey(),
  createdAt: integer("created_at").notNull(),
  bytes: integer().notNull(),
  event: text({ mode: "json" })
    .$type<DeveloperEvent & { writer?: string; chain?: readonly string[] }>()
    .notNull(),
});

// Keep this expression identical in the index and lookup. JSON tuples preserve
// arbitrary account, connection and action identifiers without delimiter collisions.
export const developerEventRoute = `json_array(
  json_extract(event, '$.type'),
  coalesce(json_extract(event, '$.data.event'), json_extract(event, '$.data.actionId'), json_extract(event, '$.data.scope')),
  json_extract(event, '$.data.resource.type'),
  coalesce(json_extract(event, '$.data.resource.accountId'), json_extract(event, '$.data.resource.connectionId'),json_extract(event, '$.data.resource.name')),
  json_extract(event, '$.data.resource.sourceId')
)`;
