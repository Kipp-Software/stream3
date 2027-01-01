import * as Schema from "effect/Schema";
export const twitchCharityTypes = [
  "channel.charity_campaign.start",
  "channel.charity_campaign.progress",
  "channel.charity_campaign.stop",
] as const;
export type TwitchCharityEventType = (typeof twitchCharityTypes)[number];
export const isTwitchCharityEvent = (
  type: string,
): type is TwitchCharityEventType =>
  twitchCharityTypes.some((value) => value === type);
const text = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const id = text(512).check(Schema.isMinLength(1));
const time = text(100).check(Schema.isMinLength(1));
export const TwitchCharityMoneySchema = Schema.Struct({
  value: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
  ),
  decimal_places: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 0, maximum: 6 }),
  ),
  currency: Schema.String.check(Schema.isPattern(/^[A-Z]{3}$/)),
});
const common = {
  id,
  broadcaster_id: id,
  broadcaster_login: text(100).check(Schema.isMinLength(1)),
  broadcaster_name: text(200).check(Schema.isMinLength(1)),
  charity_name: text(200).check(Schema.isMinLength(1)),
  charity_description: text(2000),
  charity_logo: text(2000),
  charity_website: text(2000),
  current_amount: TwitchCharityMoneySchema,
  target_amount: TwitchCharityMoneySchema,
};
export const TwitchCharityStartWireSchema = Schema.Struct({
  ...common,
  started_at: time,
  stopped_at: Schema.optional(Schema.Never),
});
export const TwitchCharityProgressWireSchema = Schema.Struct({
  ...common,
  started_at: Schema.optional(Schema.Never),
  stopped_at: Schema.optional(Schema.Never),
});
export const TwitchCharityStopWireSchema = Schema.Struct({
  ...common,
  stopped_at: time,
  started_at: Schema.optional(Schema.Never),
});
export function twitchCharityExample(type: TwitchCharityEventType) {
  return {
    account_id: "12345",
    id: "campaign-example",
    broadcaster_id: "12345",
    broadcaster_login: "channel",
    broadcaster_name: "Channel",
    broadcaster_user_id: "12345",
    charity_name: "Community Relief",
    charity_description: "Supporting our neighbors",
    charity_logo: "https://example.com/logo.png",
    charity_website: "https://example.com",
    "current_amount.value": 550,
    "current_amount.decimal_places": 2,
    "current_amount.currency": "USD",
    "target_amount.value": 10000,
    "target_amount.decimal_places": 2,
    "target_amount.currency": "USD",
    "charity.id": "campaign-example",
    "charity.name": "Community Relief",
    "charity.description": "Supporting our neighbors",
    "charity.logo": "https://example.com/logo.png",
    "charity.website": "https://example.com",
    "charity.currentAmount.value": 5.5,
    "charity.currentAmount.valueMinor": 550,
    "charity.currentAmount.currency": "USD",
    "charity.targetAmount.value": 100,
    "charity.targetAmount.valueMinor": 10000,
    "charity.targetAmount.currency": "USD",
    ...(type === "channel.charity_campaign.start"
      ? {
          started_at: "2026-10-23T12:00:00.123456789Z",
          "charity.startedAt": "2026-10-23T12:00:00.123456789Z",
        }
      : type === "channel.charity_campaign.stop"
        ? {
            stopped_at: "2026-10-23T13:00:00.123456789Z",
            "charity.stoppedAt": "2026-10-23T13:00:00.123456789Z",
          }
        : {}),
  };
}
