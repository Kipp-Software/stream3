import * as Schema from "effect/Schema";
import { validateOverlay } from "@stream3/contracts";
import type { OverlayDocument } from "../overlay-document.ts";
import { studioStorageVersion } from "./studio-storage.ts";
import { documentRowSchema } from "./schema.ts";

const HostMetadataSchema = Schema.Struct({
  storageVersion: Schema.Literal(studioStorageVersion),
  overlayOrder: Schema.optional(Schema.Array(Schema.String)),
  hostId: Schema.String,
  hostName: Schema.String,
  adminToken: Schema.String,
});
export function decodeHostMetadata(json: string) {
  try {
    const saved = Schema.decodeUnknownSync(HostMetadataSchema)(
      JSON.parse(json),
    );
    if (
      ![saved.hostId, saved.hostName, saved.adminToken].every(
        (value) => value.trim().length > 0,
      )
    )
      throw new Error("Missing host metadata");
    return {
      overlayOrder: saved.overlayOrder ?? [],
      hostId: saved.hostId,
      hostName: saved.hostName,
      adminToken: saved.adminToken,
    };
  } catch (cause) {
    throw new Error(
      "Studio identity is invalid or uses an unsupported storage version. Restore a studio backup.",
      { cause },
    );
  }
}
export function decodeStoredDocument(stored: unknown): OverlayDocument {
  try {
    const row = Schema.decodeUnknownSync(documentRowSchema)(stored);
    const overlay = validateOverlay(row.draft);
    const published =
      row.published === null ? null : validateOverlay(row.published);
    if (
      row.formatVersion !== 1 ||
      overlay.id !== row.id ||
      (published && published.id !== row.id) ||
      (row.archived && row.trashed) ||
      !Number.isSafeInteger(row.revision) ||
      row.revision < 1 ||
      !row.token.trim()
    )
      throw new Error("Invalid document identity or lifecycle");
    if (
      published
        ? !Number.isSafeInteger(row.publishedRevision) ||
          row.publishedRevision < 1 ||
          !Number.isSafeInteger(row.publishedVersion) ||
          row.publishedVersion < 1
        : row.publishedRevision !== 0 || row.publishedVersion !== 0
    )
      throw new Error("Invalid publication metadata");
    return {
      revision: row.revision,
      overlay,
      publication: published
        ? {
            overlay: published,
            revision: row.publishedRevision,
            version: row.publishedVersion,
          }
        : null,
      pinned: row.pinned,
      token: row.token,
      status: row.trashed ? "trashed" : row.archived ? "archived" : "active",
      template: row.template,
    };
  } catch (cause) {
    throw new Error(
      "A stored overlay has inconsistent identity, lifecycle or publication data. Restore a studio backup.",
      { cause },
    );
  }
}

export function decodeVersionOverlay(input: unknown, overlayId: string) {
  const overlay = validateOverlay(input);
  if (overlay.id !== overlayId)
    throw new Error("Stored version belongs to another overlay");
  return overlay;
}
