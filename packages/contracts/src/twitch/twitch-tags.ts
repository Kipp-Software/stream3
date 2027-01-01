import * as Schema from "effect/Schema";
import type { AutomationPlatformOperation } from "../automation/automation-platform";
export function twitchTagError(tag: string): string | undefined {
  return Array.from(tag).length > 25 || !/^[\p{L}\p{N}]+$/u.test(tag)
    ? "Twitch tags use up to 25 letters or numbers without spaces."
    : undefined;
}
export function twitchTagsError(tags: readonly string[]): string | undefined {
  return tags.length > 10
    ? "Use up to 10 tags."
    : new Set(tags).size !== tags.length
      ? "Remove exact duplicate tags."
      : tags.map(twitchTagError).find(Boolean);
}
export const TwitchTagSchema = Schema.String.check(
  Schema.makeFilter(twitchTagError),
);
export const TwitchTagsSchema = Schema.Array(TwitchTagSchema).check(
  Schema.isMaxLength(10),
  Schema.makeFilter(twitchTagsError),
);
export type TwitchTagsOperation = Extract<
  AutomationPlatformOperation,
  { type: "tag-set" | "tag-clear" | "tag-add" | "tag-remove" }
>;
export const isTwitchTagsOperation = (
  op: AutomationPlatformOperation,
): op is TwitchTagsOperation =>
  op.type === "tag-set" ||
  op.type === "tag-clear" ||
  op.type === "tag-add" ||
  op.type === "tag-remove";
export function deriveTwitchTags(
  initial: readonly string[],
  tag: string,
  action: "add" | "remove",
): string[] {
  const error = twitchTagsError(initial) ?? twitchTagError(tag);
  if (error) throw new Error(error);
  const tags =
    action === "add"
      ? initial.includes(tag)
        ? [...initial]
        : [...initial, tag]
      : initial.filter((value) => value !== tag);
  const resultError = twitchTagsError(tags);
  if (resultError) throw new Error(resultError);
  return tags;
}
const common = {
  kind: Schema.Literal("twitch-tags"),
  account_id: Schema.String.check(Schema.isPattern(/^[1-9][0-9]{0,99}$/)),
  tags: TwitchTagsSchema,
};
export const TwitchTagsPlanSchema = Schema.Union([
  Schema.Struct({
    ...common,
    action: Schema.Literal("set"),
    tag: Schema.optional(Schema.Never),
    initial_tags: Schema.optional(Schema.Never),
  }),
  Schema.Struct({
    ...common,
    action: Schema.Literal("clear"),
    tag: Schema.optional(Schema.Never),
    initial_tags: Schema.optional(Schema.Never),
  }).check(
    Schema.makeFilter(
      (plan) =>
        plan.tags.length === 0 || "Clearing tags requires an empty list.",
    ),
  ),
  Schema.Struct({
    ...common,
    action: Schema.Literals(["add", "remove"]),
    tag: TwitchTagSchema,
    initial_tags: TwitchTagsSchema,
  }).check(
    Schema.makeFilter((plan) => {
      try {
        const expected = deriveTwitchTags(
          plan.initial_tags,
          plan.tag,
          plan.action,
        );
        return (
          (expected.length === plan.tags.length &&
            expected.every((tag, index) => tag === plan.tags[index])) ||
          "The desired tags must match the captured change."
        );
      } catch {
        return "The tag change exceeds the supported list bounds.";
      }
    }),
  ),
]);
export type TwitchTagsPlan = typeof TwitchTagsPlanSchema.Type;
export const TwitchTagsResultSchema = Schema.Struct({
  success: Schema.Literal(true),
});
export const twitchTagsResultCapacity = { success: false };
export const twitchTagsExample = { success: true } as const;
