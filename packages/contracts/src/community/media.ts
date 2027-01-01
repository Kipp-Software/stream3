import * as Schema from "effect/Schema";
import { directoryKey } from "./directories";

const field = Schema.String.check(
  Schema.isPattern(/^[a-z][a-z0-9_.-]{0,79}$/u),
);
export const CommunityMediaSchema = Schema.Struct({
  id: directoryKey,
  label: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100)),
  source: Schema.Literals(["folder", "obs"]),
  binding: field,
  sourceName: Schema.optional(field),
  display: Schema.Boolean,
  discord: Schema.optional(field),
});
export type CommunityMedia = typeof CommunityMediaSchema.Type;
export const CommunityMediaListSchema = Schema.Array(
  CommunityMediaSchema,
).check(
  Schema.isMaxLength(8),
  Schema.makeFilter(
    (items) =>
      new Set(items.map((item) => item.id)).size === items.length ||
      "Media IDs must be unique",
  ),
);
export const ImageUploadApprovalSchema = Schema.Struct({
  connectionId: Schema.String.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(200),
  ),
  revision: Schema.Int.check(Schema.isGreaterThan(0)),
});
export const ImageUploadApprovalsSchema = Schema.Record(
  directoryKey,
  ImageUploadApprovalSchema,
);
/** Image capture reads the built-in engine only, including shared scene settings. */
export function usesProductionCapture(
  media: readonly CommunityMedia[] | undefined,
  field: string,
) {
  return (
    media?.some((item) => item.source === "obs" && item.binding === field) ??
    false
  );
}

export function imageAccess(item: CommunityMedia) {
  return [
    item.source === "folder"
      ? "Images in folder " + item.binding
      : "Production " +
        item.binding +
        (item.sourceName
          ? " · source from " + item.sourceName
          : " · program output"),
    item.display ? "display in overlays" : "private preview",
    item.discord ? "optional Discord upload via " + item.discord : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

export const CommunitySoundsSchema = Schema.Array(
  Schema.Struct({
    id: directoryKey,
    source: Schema.Literals(["folder", "request"]),
    binding: directoryKey,
    output: field,
  }),
).check(
  Schema.isMaxLength(8),
  Schema.makeFilter(
    (items) =>
      new Set(items.map((i) => i.id)).size === items.length ||
      "Sound IDs must be unique",
  ),
);
