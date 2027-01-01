import { tagListError } from "../broadcast/stream-tags";
import * as Schema from "effect/Schema";
import { YoutubeModerationIdentitySchema } from "./youtube-moderation";
import { YoutubeBroadcastPrivacySchema } from "./youtube-broadcast-events";
/** YouTube limits are checked after interpolation; empty descriptions deliberately clear. */
export function youtubeMetadataError(value: {
  title?: string;
  description?: string;
}): string | undefined {
  for (const text of [value.title, value.description]) {
    if (text === undefined) continue;
    if (/[\uD800-\uDFFF]/u.test(text))
      return "YouTube metadata must contain valid Unicode text.";
    if (/[<>]/.test(text))
      return "YouTube titles and descriptions cannot contain < or >.";
  }
  if (
    value.title !== undefined &&
    (!value.title.trim() || Array.from(value.title).length > 100)
  )
    return "Enter a YouTube title of 1–100 characters.";
  if (
    value.description !== undefined &&
    new TextEncoder().encode(value.description).length > 5000
  )
    return "Shorten the description to 5,000 UTF-8 bytes.";
}
/** Maximum encoded acknowledgement fields reserved before a YouTube metadata write. */
export const youtubeMetadataResultCapacity = {
  confirmed: false,
  acknowledged: false,
  details_available: false,
  video_id: "\u0000".repeat(512),
};

export function youtubeTagsError(tags: readonly string[]) {
  const error = tagListError(tags);
  if (error) return error;
  if (tags.some((tag) => /[\uD800-\uDFFF]/u.test(tag)))
    return "YouTube tags must contain valid Unicode text.";
  const length =
    Array.from(tags.join(",")).length +
    tags.filter((tag) => tag.includes(" ")).length * 2;
  if (length > 500) return "Shorten the tags to 500 characters in total.";
}
export const youtubeBroadcastChangeFields = {
  categoryId: Schema.optional(Schema.String.check(Schema.isMaxLength(2000))),
  title: Schema.optional(Schema.String.check(Schema.isMaxLength(2000))),
  description: Schema.optional(Schema.String.check(Schema.isMaxLength(5000))),
  tags: Schema.optional(
    Schema.Struct({
      mode: Schema.Literals(["replace", "add", "remove"]),
      values: Schema.Array(Schema.String.check(Schema.isMaxLength(2000))).check(
        Schema.isMaxLength(100),
      ),
    }),
  ),
  privacy: Schema.optional(YoutubeBroadcastPrivacySchema),
};
const Changes = Schema.Struct(youtubeBroadcastChangeFields);
export type YoutubeChanges = typeof Changes.Type;
export function youtubeChangesError(
  changes: YoutubeChanges,
  templates = false,
) {
  const { title, description, tags, privacy, categoryId } = changes;
  if (
    categoryId !== undefined &&
    !(templates && categoryId.includes("{{")) &&
    !/^[1-9][0-9]{0,19}$/.test(categoryId)
  )
    return "Enter a positive numeric YouTube category ID.";
  if (
    title === undefined &&
    description === undefined &&
    tags === undefined &&
    categoryId === undefined &&
    privacy === undefined
  )
    return "Choose at least one broadcast change.";
  const error = youtubeMetadataError({
    title: templates && title?.includes("{{") ? undefined : title,
    description:
      templates && description?.includes("{{") ? undefined : description,
  });
  if (error || !tags) return error;
  if (tags.mode !== "replace" && !tags.values.length)
    return "Enter at least one tag to add or remove.";
  if (!templates || !tags.values.some((tag) => tag.includes("{{")))
    return youtubeTagsError(tags.values);
}
export const YoutubeBroadcastUpdatePlanSchema = Schema.Struct({
  kind: Schema.Literal("youtube-broadcast-update"),
  account_id: YoutubeModerationIdentitySchema,
  video_id: YoutubeModerationIdentitySchema,
  etag: Schema.String.check(
    Schema.isBetweenLength(1, 512),
    Schema.isPattern(/^[^\r\n]+$/),
  ),
  changes: Changes.check(
    Schema.makeFilter((changes) => youtubeChangesError(changes) ?? true),
  ),
});
export type YoutubeBroadcastUpdatePlan =
  typeof YoutubeBroadcastUpdatePlanSchema.Type;
