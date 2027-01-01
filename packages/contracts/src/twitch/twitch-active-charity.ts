import * as Schema from "effect/Schema";
import { TwitchCharityMoneySchema } from "./twitch-charity-events";
const text = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const activeFields = {
  active: Schema.Literal(true),
  campaignId: text(512).check(Schema.isMinLength(1)),
  "charity.name": text(200).check(Schema.isMinLength(1)),
  "charity.description": text(2000),
  "charity.logoUrl": text(2000),
  "charity.websiteUrl": text(2000),
  currentAmount: TwitchCharityMoneySchema.fields.value,
  currentCurrency: TwitchCharityMoneySchema.fields.currency,
  currentDecimalPlaces: TwitchCharityMoneySchema.fields.decimal_places,
  targetAmount: Schema.NullOr(TwitchCharityMoneySchema.fields.value),
  targetCurrency: Schema.NullOr(TwitchCharityMoneySchema.fields.currency),
  targetDecimalPlaces: Schema.NullOr(
    TwitchCharityMoneySchema.fields.decimal_places,
  ),
};
const active = Schema.Struct(activeFields).check(
  Schema.makeFilter(
    (row) =>
      (row.targetAmount === null) === (row.targetCurrency === null) &&
      (row.targetAmount === null) === (row.targetDecimalPlaces === null),
    {
      message:
        "The charity target amount, currency and scale must be present or null together.",
    },
  ),
);
export const TwitchActiveCharityResultSchema = Schema.Union([
  Schema.Struct({ active: Schema.Literal(false) }),
  active,
]);
export type TwitchActiveCharityResult =
  typeof TwitchActiveCharityResultSchema.Type;
export const twitchActiveCharityResultFields = Object.keys(activeFields);
/** Conservative JSON-escaped capacity, not a provider response. */
export function twitchActiveCharityResultCapacity(): Record<
  string,
  string | number | boolean | null
> {
  return {
    active: false,
    campaignId: "\u0000".repeat(512),
    "charity.name": "\u0000".repeat(200),
    "charity.description": "\u0000".repeat(2000),
    "charity.logoUrl": "\u0000".repeat(2000),
    "charity.websiteUrl": "\u0000".repeat(2000),
    currentAmount: Number.MAX_SAFE_INTEGER,
    currentCurrency: "USD",
    currentDecimalPlaces: 6,
    targetAmount: Number.MAX_SAFE_INTEGER,
    targetCurrency: "USD",
    targetDecimalPlaces: 6,
  };
}
export const twitchActiveCharityExample: Record<
  string,
  string | number | boolean | null
> = {
  active: true,
  campaignId: "campaign-example",
  "charity.name": "Community Relief",
  "charity.description": "Supporting our neighbors",
  "charity.logoUrl": "https://example.com/logo.png",
  "charity.websiteUrl": "https://example.com",
  currentAmount: 525,
  currentCurrency: "USD",
  currentDecimalPlaces: 2,
  targetAmount: 10000,
  targetCurrency: "USD",
  targetDecimalPlaces: 2,
};
