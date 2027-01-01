import * as Schema from "effect/Schema";
export const KickChannelUpdateFilterSchema = Schema.Struct({
  gameOnly: Schema.optional(Schema.Boolean),
  categoryId: Schema.optional(
    Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100)),
  ),
  categoryName: Schema.optional(Schema.String.check(Schema.isMaxLength(200))),
}).check(
  Schema.makeFilter(
    (value) =>
      value.categoryName === undefined || value.categoryId !== undefined,
    { message: "A saved category label requires a category ID." },
  ),
);
export const kickChannelUpdateExample = {
  title: "New stream title",
  category: "New game",
  category_id: "42",
  category_thumbnail: "https://example.com/category.png",
  language: "en",
  has_mature_content: false,
  history_status: "continuous",
  old_title: "Previous stream title",
  old_category_id: "41",
  old_category: "Previous game",
  old_category_thumbnail: "https://example.com/previous.png",
  title_updated: true,
  category_updated: true,
};
export const kickChannelUpdateFieldLabels: Record<
  keyof typeof kickChannelUpdateExample,
  string
> = {
  title: "Title",
  category: "Category",
  category_id: "Category ID",
  category_thumbnail: "Category thumbnail",
  language: "Language",
  has_mature_content: "Mature content",
  history_status: "History status",
  old_title: "Previous title",
  old_category_id: "Previous category ID",
  old_category: "Previous category",
  old_category_thumbnail: "Previous category thumbnail",
  title_updated: "Title changed",
  category_updated: "Category changed",
};
