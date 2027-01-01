import * as Schema from "effect/Schema";
import type { AutomationPlatformOperation } from "../automation/automation-platform";
import { titleLimits } from "../broadcast/stream-settings";
export const KickCategoryIdSchema = Schema.String.check(
  Schema.isPattern(/^[1-9]\d{0,15}$/),
  Schema.makeFilter((value) => Number.isSafeInteger(Number(value))),
);
export function kickTitleError(text: string): string | undefined {
  return !text.trim() || Array.from(text).length > titleLimits.kick
    ? "Enter a Kick title of 1–140 Unicode characters, including surrounding spaces."
    : undefined;
}
export function kickCategoryNameError(name: string): string | undefined {
  return !name.trim() || name.length > 100
    ? "Enter an exact Kick category name of at most 100 characters."
    : undefined;
}
export const KickCategoryThumbnailSchema = Schema.String.check(
  Schema.isMaxLength(2000),
  Schema.makeFilter((value) => {
    if (
      /[\s\\]/u.test(value) ||
      Array.from(value).some(
        (char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127,
      )
    )
      return false;
    try {
      const url = new URL(value);
      return (
        ["http:", "https:"].includes(url.protocol) &&
        !url.username &&
        !url.password
      );
    } catch {
      return false;
    }
  }),
);
export const KickCategoryDetailsSchema = Schema.Struct({
  id: KickCategoryIdSchema,
  name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
  thumbnail: Schema.NullOr(KickCategoryThumbnailSchema),
});
export type KickChannelOperation = Extract<
  AutomationPlatformOperation,
  { type: "title" | "category" }
> & { provider: "kick" };
export const isKickChannelOperation = (
  operation: AutomationPlatformOperation,
): operation is KickChannelOperation =>
  operation.provider === "kick" &&
  (operation.type === "title" || operation.type === "category");
export const KickCategoryResultSchema = Schema.Struct({
  confirmed: Schema.Literal(true),
  acknowledged: Schema.Literal(true),
  "category.id": KickCategoryIdSchema,
  "category.name": KickCategoryDetailsSchema.fields.name,
  "category.success": Schema.Literal(true),
  "category.thumbnail": KickCategoryDetailsSchema.fields.thumbnail,
});
export const kickTitleExample = {
  confirmed: true,
  acknowledged: true,
  titleSuccess: true,
} as const;
export const kickCategoryExample = {
  confirmed: true,
  acknowledged: true,
  "category.id": "42",
  "category.name": "Just Chatting",
  "category.success": true,
  "category.thumbnail": "https://files.kick.com/category.png",
} as const;
export const kickCategoryResultCapacity = {
  ...kickCategoryExample,
  "category.id": "9".repeat(16),
  "category.name": "\0".repeat(200),
  "category.thumbnail": "\0".repeat(2000),
};
