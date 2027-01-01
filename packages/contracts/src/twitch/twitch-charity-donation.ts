import * as Schema from "effect/Schema";
import { TwitchCharityMoneySchema } from "./twitch-charity-events";
const text = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const id = text(512).check(Schema.isMinLength(1));
export const twitchCharityDonationTypes = [
  "channel.charity_campaign.donate",
] as const;
export const TwitchCharityDonationWireSchema = Schema.Struct({
  id,
  campaign_id: id,
  broadcaster_user_id: id,
  broadcaster_user_login: text(100).check(Schema.isMinLength(1)),
  broadcaster_user_name: text(200).check(Schema.isMinLength(1)),
  user_id: id,
  user_login: text(100).check(Schema.isMinLength(1)),
  user_name: text(120).check(Schema.isMinLength(1)),
  charity_name: text(200).check(Schema.isMinLength(1)),
  charity_description: text(2000),
  charity_logo: text(2000),
  charity_website: text(2000),
  amount: TwitchCharityMoneySchema,
});
function canonicalMillionths(value: number): bigint | undefined {
  if (!Number.isFinite(value) || value < 0 || value > Number.MAX_SAFE_INTEGER)
    return undefined;
  const [mantissa, exponent = "0"] = value.toString().split("e");
  const [whole, fraction = ""] = mantissa!.split(".");
  const shift = 6 + Number(exponent) - fraction.length;
  if (shift < 0) return undefined;
  return BigInt(whole! + fraction) * 10n ** BigInt(shift);
}
export function isTwitchCharityBound(value: unknown): value is number {
  return typeof value === "number" && canonicalMillionths(value) !== undefined;
}
export function parseTwitchCharityBound(raw: string): number {
  if (raw.length > 100 || !/^\d+(?:\.\d{1,6})?$/.test(raw))
    throw Error("Enter a nonnegative amount with up to 6 decimal places.");
  const [whole, fraction = ""] = raw.split(".");
  const exact = BigInt(whole!) * 1000000n + BigInt(fraction.padEnd(6, "0"));
  const value = Number(raw);
  if (!isTwitchCharityBound(value) || canonicalMillionths(value) !== exact)
    throw Error(
      "Enter an amount that can be represented exactly, up to the maximum safe integer.",
    );
  return value;
}
const bound = Schema.Number.check(
  Schema.makeFilter(isTwitchCharityBound, {
    message: "Enter a nonnegative safe amount with up to 6 decimal places.",
  }),
);
export const twitchCharityTriggerFilterSchema = (draft: boolean) =>
  Schema.Struct({
    min: Schema.optional(draft ? Schema.Union([bound, text(100)]) : bound),
    max: Schema.optional(draft ? Schema.Union([bound, text(100)]) : bound),
  }).check(
    Schema.makeFilter(
      (range) =>
        draft ||
        range.min === undefined ||
        range.max === undefined ||
        (typeof range.min === "number" &&
          typeof range.max === "number" &&
          range.min <= range.max),
      { message: "Minimum donation must not exceed maximum donation." },
    ),
  );
export const TwitchCharityTriggerFilterSchema =
  twitchCharityTriggerFilterSchema(false);
export type TwitchCharityTriggerFilter =
  typeof TwitchCharityTriggerFilterSchema.Type;
export function matchesTwitchCharityTrigger(
  filter: TwitchCharityTriggerFilter,
  fields: Record<string, unknown>,
) {
  const value = fields["charity.amount.value"];
  if (
    fields.providerType !== twitchCharityDonationTypes[0] ||
    !isTwitchCharityBound(value)
  )
    return false;
  if (
    (filter.min !== undefined && !isTwitchCharityBound(filter.min)) ||
    (filter.max !== undefined && !isTwitchCharityBound(filter.max))
  )
    return false;
  if (filter.min === undefined)
    return filter.max === undefined || value === filter.max;
  return (
    value >= Number(filter.min) &&
    (filter.max === undefined || value <= Number(filter.max))
  );
}
export const twitchCharityDonationExample = {
  userId: "456",
  user_id: "456",
  name: "Alex",
  channel_id: "12345",
  resource_id: "donation-example",
  redemption_id: "",
  campaign_id: "campaign-example",
  "amount.value": 525,
  "amount.decimal_places": 2,
  "amount.currency": "USD",
  providerType: twitchCharityDonationTypes[0],
  amount: 5.25,
  currency: "USD",
  level: "Community Relief",
  "charity.amount.currency": "USD",
  "charity.amount.value": 5.25,
  "charity.amount.valueMinor": 525,
  "charity.campaignId": "campaign-example",
  "charity.description": "Supporting our neighbors",
  "charity.logo": "https://example.com/logo.png",
  "charity.name": "Community Relief",
  "charity.website": "https://example.com",
};
