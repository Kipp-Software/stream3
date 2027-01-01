import { KickCategoryThumbnailSchema } from "@stream3/contracts";
import * as Schema from "effect/Schema";
const bounded = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const name = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(200),
);
const id = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
);
export const KickMetadataFieldsSchema = Schema.Struct({
  title: bounded(2000),
  category: name,
  category_id: Schema.String.check(
    Schema.isPattern(/^[1-9]\d{0,15}$/),
    Schema.makeFilter((value) => Number.isSafeInteger(Number(value))),
  ),
  category_thumbnail: KickCategoryThumbnailSchema,
  language: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100)),
  has_mature_content: Schema.Boolean,
});
const payloadSchema = Schema.Struct({
  broadcaster: Schema.Struct({ user_id: id, username: name }),
  metadata: Schema.Struct({
    title: bounded(2000),
    language: Schema.String.check(
      Schema.isMinLength(1),
      Schema.isMaxLength(100),
    ),
    has_mature_content: Schema.Boolean,
    category: Schema.Struct({
      id,
      name,
      thumbnail: KickCategoryThumbnailSchema,
    }),
  }),
});
export class KickMetadataPayloadError extends Error {
  constructor() {
    super("Kick channel metadata has invalid or unsupported public fields");
    this.name = "KickMetadataPayloadError";
  }
}
export function projectKickMetadata(payload: unknown) {
  let value: typeof payloadSchema.Type;
  try {
    value = Schema.decodeUnknownSync(payloadSchema)(payload);
  } catch {
    throw new KickMetadataPayloadError();
  }
  return {
    broadcasterId: String(value.broadcaster.user_id),
    broadcasterName: value.broadcaster.username,
    fields: {
      title: value.metadata.title,
      category: value.metadata.category.name,
      category_id: String(value.metadata.category.id),
      category_thumbnail: value.metadata.category.thumbnail,
      language: value.metadata.language,
      has_mature_content: value.metadata.has_mature_content,
    },
  };
}
