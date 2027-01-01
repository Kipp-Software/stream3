import * as Schema from "effect/Schema";
import type { AutomationPlatformOperation } from "../automation/automation-platform";
import { validateLiveCommand } from "../broadcast/live";
export type TwitchCategoryOperation = Extract<
  AutomationPlatformOperation,
  { type: "category" }
> & { provider: "twitch" };
export const isTwitchCategoryOperation = (
  op: AutomationPlatformOperation,
): op is TwitchCategoryOperation =>
  op.type === "category" && op.provider === "twitch";
export function twitchCategoryIdError(value: string): string | undefined {
  try {
    validateLiveCommand({
      provider: "twitch",
      action: "category",
      categoryId: value,
    });
    return undefined;
  } catch {
    return "Enter a positive safe-integer category ID.";
  }
}
export function twitchCategoryNameError(value: string): string | undefined {
  return !value.trim() || value.length > 200
    ? "Enter an exact category name of at most 200 characters."
    : undefined;
}
export function twitchCategoryLookupError(by: "id" | "name", query: string) {
  return by === "id"
    ? twitchCategoryIdError(query)
    : twitchCategoryNameError(query);
}
export function twitchCategoryBoxArt(template: string) {
  return template.replaceAll("{width}", "285").replaceAll("{height}", "380");
}
const categoryId = Schema.String.check(
  Schema.isMaxLength(512),
  Schema.makeFilter(
    (value) => !twitchCategoryIdError(value) || "Enter a valid category ID.",
  ),
);
const categoryName = Schema.String.check(
  Schema.isMaxLength(200),
  Schema.makeFilter(
    (value) => Boolean(value.trim()) || "Enter a category name.",
  ),
);
export function twitchCategoryBoxArtError(value: string): string | undefined {
  try {
    const url = new URL(value);
    if (
      value.length <= 2000 &&
      !/[{}]/.test(value) &&
      !Array.from(value).some(
        (character) =>
          character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
      ) &&
      url.protocol === "https:" &&
      !url.username &&
      !url.password
    )
      return undefined;
  } catch {}
  return "Use a resolved HTTPS box-art URL without credentials.";
}
const boxArt = Schema.String.check(
  Schema.makeFilter(
    (value) =>
      !twitchCategoryBoxArtError(value) || "Use a valid category box-art URL.",
  ),
);
export const TwitchCategoryLookupResultSchema = Schema.Union([
  Schema.Struct({ found: Schema.Literal(false) }),
  Schema.Struct({
    found: Schema.Literal(true),
    gameId: categoryId,
    gameName: categoryName,
    gameBoxArt: boxArt,
    gameBoxArtTemplate: Schema.String.check(Schema.isMaxLength(2000)),
    gameIgdbId: Schema.String.check(Schema.isPattern(/^\d{0,100}$/)),
  }).check(
    Schema.makeFilter(
      (row) =>
        twitchCategoryBoxArt(row.gameBoxArtTemplate) === row.gameBoxArt ||
        "Twitch box art must match the resolved template.",
    ),
  ),
]);
export const twitchCategoryLookupCapacity = {
  found: true,
  gameId: "9".repeat(16),
  gameName: "\0".repeat(200),
  gameBoxArt: "\0".repeat(2000),
  gameBoxArtTemplate: "\0".repeat(2000),
  gameIgdbId: "9".repeat(100),
};
export const twitchCategoryLookupExample = {
  found: true,
  gameId: "509658",
  gameName: "Just Chatting",
  gameBoxArt: "https://static-cdn.jtvnw.net/ttv-boxart/509658-285x380.jpg",
  gameBoxArtTemplate:
    "https://static-cdn.jtvnw.net/ttv-boxart/509658-{width}x{height}.jpg",
  gameIgdbId: "",
} as const;
export const TwitchCategoryPlanSchema = Schema.Struct({
  kind: Schema.Literal("twitch-category"),
  account_id: Schema.String.check(Schema.isPattern(/^[1-9][0-9]{0,99}$/)),
  category_id: categoryId,
  category_name: categoryName,
  box_art: boxArt,
  selector: Schema.Union([
    Schema.Struct({ type: Schema.Literal("id"), id: categoryId }),
    Schema.Struct({
      type: Schema.Literal("name"),
      name: categoryName.check(
        Schema.makeFilter(
          (value) => value === value.trim() || "Use a trimmed category name.",
        ),
      ),
    }),
  ]),
}).check(
  Schema.makeFilter(
    (plan) =>
      (plan.selector.type === "id"
        ? plan.selector.id === plan.category_id
        : plan.selector.name === plan.category_name) ||
      "The resolved category must match its requested selector.",
  ),
);
export type TwitchCategoryPlan = typeof TwitchCategoryPlanSchema.Type;
export const TwitchCategoryResultSchema = Schema.Struct({
  confirmed: Schema.Literal(true),
  gameSuccess: Schema.Literal(true),
  gameId: categoryId,
  gameName: categoryName,
  gameBoxArt: boxArt,
});
export const twitchCategoryResultCapacity = {
  confirmed: false,
  gameSuccess: false,
  gameId: "\0".repeat(512),
  gameName: "\0".repeat(200),
  gameBoxArt: "\0".repeat(2000),
};
export const twitchCategoryExample = {
  confirmed: true,
  gameSuccess: true,
  gameId: "509658",
  gameName: "Just Chatting",
  gameBoxArt: "https://static-cdn.jtvnw.net/ttv-boxart/509658-285x380.jpg",
} as const;
