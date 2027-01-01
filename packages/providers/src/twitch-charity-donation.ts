import * as Schema from "effect/Schema";
import {
  TwitchCharityDonationWireSchema,
  twitchCharityDonationTypes,
  type Activity,
} from "@stream3/contracts";
import { charityMajorAmount } from "./twitch-charity-money.ts";
export const isTwitchCharityDonationType = (
  value: string,
): value is (typeof twitchCharityDonationTypes)[number] =>
  twitchCharityDonationTypes.some((type) => type === value);
export function projectTwitchCharityDonation(
  payload: unknown,
  observedAt: number,
): Partial<Activity> {
  const wire = Schema.decodeUnknownSync(TwitchCharityDonationWireSchema)(
    payload,
  );
  if (!Number.isSafeInteger(observedAt))
    throw Error("Invalid charity donation delivery time.");
  const amount = charityMajorAmount(
    wire.amount.value,
    wire.amount.decimal_places,
  );
  return {
    type: "charity",
    actor: { provider: "twitch", userId: wire.user_id },
    name: wire.user_name,
    anonymous: false,
    level: wire.charity_name,
    amount,
    currency: wire.amount.currency,
    fields: {
      campaign_id: wire.campaign_id,
      "amount.value": wire.amount.value,
      "amount.decimal_places": wire.amount.decimal_places,
      "amount.currency": wire.amount.currency,
      "charity.amount.currency": wire.amount.currency,
      "charity.amount.value": amount,
      "charity.amount.valueMinor": wire.amount.value,
      "charity.campaignId": wire.campaign_id,
      "charity.description": wire.charity_description,
      "charity.logo": wire.charity_logo,
      "charity.name": wire.charity_name,
      "charity.website": wire.charity_website,
    },
  };
}
