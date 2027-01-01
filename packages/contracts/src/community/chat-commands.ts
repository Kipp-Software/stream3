import * as Schema from "effect/Schema";
import type { CommunitySetting } from "./settings";

const key = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(80));
export const TwitchCommandDeclarationSchema = Schema.Struct({
  account: key,
  sender: key,
  enabled: key,
  commands: Schema.Array(
    Schema.String.check(
      Schema.isMaxLength(100),
      Schema.isPattern(
        /^![a-zA-Z][a-zA-Z0-9_-]{0,31}(?: [a-zA-Z0-9_-]{1,32}){0,4}$/u,
      ),
    ),
  ).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(12),
    Schema.makeFilter(
      (values) =>
        new Set(values).size === values.length ||
        "List each approved command once",
    ),
  ),
});

export function twitchCommandDeclarationError(
  rule: typeof TwitchCommandDeclarationSchema.Type | undefined,
  fields: readonly CommunitySetting[],
) {
  if (!rule) return;
  if (
    !fields.some(
      (f) =>
        f.key === rule.account &&
        f.type === "account" &&
        f.provider === "twitch" &&
        f.required &&
        !("visibleWhen" in f && f.visibleWhen),
    ) ||
    !fields.some(
      (f) =>
        f.key === rule.sender &&
        f.type === "text" &&
        f.required &&
        !f.default &&
        !f.layout &&
        !("visibleWhen" in f && f.visibleWhen),
    ) ||
    !fields.some(
      (f) =>
        f.key === rule.enabled &&
        f.type === "boolean" &&
        f.default === false &&
        !f.layout &&
        !("visibleWhen" in f && f.visibleWhen),
    )
  )
    return "Declare a required Twitch account, an unpaged trusted sender ID without a preset and an unpaged opt-in switch that defaults to off.";
}
