import { createSelectSchema } from "drizzle-orm/effect-schema";
import * as Schema from "effect/Schema";
import {
  integer,
  primaryKey,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";
import type { Overlay, Asset } from "@stream3/contracts";

// JSON columns contain versioned domain documents; searchable identity and lifecycle
// fields stay in columns. Types flow from the schema into every repository query.
export const hostState = sqliteTable("state", {
  id: integer().primaryKey(),
  json: text().notNull(),
});
export const documents = sqliteTable("overlay_documents", {
  id: text().primaryKey(),
  revision: integer().notNull().default(1),
  draft: text({ mode: "json" }).$type<Overlay>().notNull(),
  published: text({ mode: "json" }).$type<Overlay | null>(),
  token: text().notNull().unique(),
  pinned: integer({ mode: "boolean" }).notNull().default(false),
  archived: integer({ mode: "boolean" }).notNull().default(false),
  trashed: integer({ mode: "boolean" }).notNull().default(false),
  template: integer({ mode: "boolean" }).notNull().default(false),
  publishedRevision: integer("published_revision").notNull().default(0),
  publishedVersion: integer("published_version").notNull().default(0),
  formatVersion: integer("format_version").notNull().default(1),
});
export const versions = sqliteTable(
  "overlay_versions",
  {
    overlayId: text("overlay_id").notNull(),
    version: integer().notNull(),
    revision: integer().notNull(),
    label: text().notNull(),
    created: text().notNull(),
    json: text({ mode: "json" }).$type<Overlay>().notNull(),
  },
  (table) => [primaryKey({ columns: [table.overlayId, table.version] })],
);
export const assets = sqliteTable("design_assets", {
  id: text().primaryKey(),
  overlayId: text("overlay_id").notNull(),
  hash: text().notNull(),
  json: text({ mode: "json" }).$type<Asset>().notNull(),
});

// Validate the persisted row envelope from the table definition. Overlay JSON is
// validated by the domain's validateOverlay at hydration, including its invariants.
export const documentRowSchema = createSelectSchema(documents, {
  draft: Schema.Unknown,
  published: Schema.Unknown,
});
