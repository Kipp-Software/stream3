import * as Schema from "effect/Schema";
import {
  TwitchCharityStartWireSchema,
  TwitchCharityProgressWireSchema,
  TwitchCharityStopWireSchema,
  type TwitchCharityEventType,
} from "@stream3/contracts";
import { isProviderTimestamp } from "./provider-time.ts";

import { charityMajorAmount } from "./twitch-charity-money.ts";
const schemas = {
  "channel.charity_campaign.start": TwitchCharityStartWireSchema,
  "channel.charity_campaign.progress": TwitchCharityProgressWireSchema,
  "channel.charity_campaign.stop": TwitchCharityStopWireSchema,
};
export function projectTwitchCharity(
  type: TwitchCharityEventType,
  payload: unknown,
) {
  const wire = Schema.decodeUnknownSync(schemas[type])(payload);
  if (
    (wire.started_at !== undefined && !isProviderTimestamp(wire.started_at)) ||
    (wire.stopped_at !== undefined && !isProviderTimestamp(wire.stopped_at))
  )
    throw Error("Invalid charity campaign timestamp.");
  const current = charityMajorAmount(
    wire.current_amount.value,
    wire.current_amount.decimal_places,
  );
  const target = charityMajorAmount(
    wire.target_amount.value,
    wire.target_amount.decimal_places,
  );
  return {
    eventType: type,
    userId: "",
    fields: {
      id: wire.id,
      broadcaster_id: wire.broadcaster_id,
      broadcaster_login: wire.broadcaster_login,
      broadcaster_name: wire.broadcaster_name,
      broadcaster_user_id: wire.broadcaster_id,
      charity_name: wire.charity_name,
      charity_description: wire.charity_description,
      charity_logo: wire.charity_logo,
      charity_website: wire.charity_website,
      "current_amount.value": wire.current_amount.value,
      "current_amount.decimal_places": wire.current_amount.decimal_places,
      "current_amount.currency": wire.current_amount.currency,
      "target_amount.value": wire.target_amount.value,
      "target_amount.decimal_places": wire.target_amount.decimal_places,
      "target_amount.currency": wire.target_amount.currency,
      "charity.id": wire.id,
      "charity.name": wire.charity_name,
      "charity.description": wire.charity_description,
      "charity.logo": wire.charity_logo,
      "charity.website": wire.charity_website,
      "charity.currentAmount.currency": wire.current_amount.currency,
      "charity.currentAmount.value": current,
      "charity.currentAmount.valueMinor": wire.current_amount.value,
      "charity.targetAmount.currency": wire.target_amount.currency,
      "charity.targetAmount.value": target,
      "charity.targetAmount.valueMinor": wire.target_amount.value,
      ...(wire.started_at !== undefined
        ? { started_at: wire.started_at, "charity.startedAt": wire.started_at }
        : {}),
      ...(wire.stopped_at !== undefined
        ? { stopped_at: wire.stopped_at, "charity.stoppedAt": wire.stopped_at }
        : {}),
    },
  };
}
