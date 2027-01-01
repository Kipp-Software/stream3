import * as Schema from "effect/Schema";
import { defineSchemaEvent } from "../automation/automation-event-fields";
import { AutomationRuntimeTextSchema as text } from "../automation/automation-value";

// Supporter integrations normalize into editable custom sources. Public grants
// use this fixed projection of the normalized event, independent of user mappings.
// Keep all selected values scalar. Never pass generic JSON or profile objects.
const number = Schema.Number.check(Schema.isFinite());
const connection = { connection_id: text };
const tip = {
  ...connection,
  name: text,
  amount: number,
  currency: text,
  message: text,
};
const kofi = Schema.Struct({
  ...tip,
  is_public: Schema.Boolean,
  message_id: text,
  timestamp: text,
});
const patreon = Schema.Struct({
  ...connection,
  name: text,
  member_id: text,
  patron_status: text,
  entitled_amount_cents: Schema.NullOr(number),
  is_free_trial: Schema.NullOr(Schema.Boolean),
  is_gifted: Schema.NullOr(Schema.Boolean),
});
const envelope = {
  ...connection,
  shop_id: text,
  event_id: text,
  event_created_at: text,
};
const payment = { ...envelope, ...tip, resource_id: text };
const membership = Schema.Struct({
  ...envelope,
  name: text,
  member_id: text,
  subscription_type: Schema.optional(text),
  tier_id: Schema.optional(text),
  interval: Schema.optional(text),
  membership_amount: Schema.optional(number),
  membership_currency: Schema.optional(text),
});
const gift = { ...payment, product_id: text, product_name: text };
const draw = Schema.Struct({
  ...gift,
  draw_type: text,
  giveaway_id: text,
  duration_seconds: number,
});

function projection<
  const Payload extends Schema.Top & { readonly DecodingServices: never },
>(source: string, event: string, payload: Payload) {
  return defineSchemaEvent({
    source,
    event,
    payload,
    visibility: "restricted",
    delivery: "durable",
    presets: [],
  });
}
export const supporterEventCatalog = {
  "kofi:tip": projection("kofi", "tip", kofi),
  "kofi:subscription": projection("kofi", "subscription", kofi),
  "kofi:resub": projection("kofi", "resub", kofi),
  "kofi:kofi.commission": projection("kofi", "kofi.commission", kofi),
  "kofi:merch.order": projection("kofi", "merch.order", kofi),
  "patreon:patreon.member.created": projection(
    "patreon",
    "patreon.member.created",
    patreon,
  ),
  "patreon:patreon.member.updated": projection(
    "patreon",
    "patreon.member.updated",
    patreon,
  ),
  "patreon:patreon.member.deleted": projection(
    "patreon",
    "patreon.member.deleted",
    patreon,
  ),
  "patreon:patreon.pledge.created": projection(
    "patreon",
    "patreon.pledge.created",
    patreon,
  ),
  "patreon:patreon.pledge.updated": projection(
    "patreon",
    "patreon.pledge.updated",
    patreon,
  ),
  "patreon:patreon.pledge.deleted": projection(
    "patreon",
    "patreon.pledge.deleted",
    patreon,
  ),
  "fourthwall:tip": projection("fourthwall", "tip", Schema.Struct(payment)),
  "fourthwall:subscription": projection(
    "fourthwall",
    "subscription",
    membership,
  ),
  "fourthwall:fourthwall.membership.changed": projection(
    "fourthwall",
    "fourthwall.membership.changed",
    membership,
  ),
  "fourthwall:fourthwall.membership.expired": projection(
    "fourthwall",
    "fourthwall.membership.expired",
    membership,
  ),
  "fourthwall:merch.order": projection(
    "fourthwall",
    "merch.order",
    Schema.Struct({ ...payment, status: Schema.optional(text) }),
  ),
  "fourthwall:fourthwall.order.updated": projection(
    "fourthwall",
    "fourthwall.order.updated",
    Schema.Struct({ ...payment, status: text, update_type: text }),
  ),
  "fourthwall:fourthwall.gift.purchased": projection(
    "fourthwall",
    "fourthwall.gift.purchased",
    Schema.Struct({ ...gift, quantity: number }),
  ),
  "fourthwall:fourthwall.gift.draw.started": projection(
    "fourthwall",
    "fourthwall.gift.draw.started",
    draw,
  ),
  "fourthwall:fourthwall.gift.draw.ended": projection(
    "fourthwall",
    "fourthwall.gift.draw.ended",
    draw,
  ),
  "fourthwall:fourthwall.product.created": projection(
    "fourthwall",
    "fourthwall.product.created",
    Schema.Struct({ ...envelope, name: text, product_id: text, slug: text }),
  ),
  "fourthwall:fourthwall.product.updated": projection(
    "fourthwall",
    "fourthwall.product.updated",
    Schema.Struct({ ...envelope, product_count: number }),
  ),
  "fourthwall:fourthwall.newsletter.subscribed": projection(
    "fourthwall",
    "fourthwall.newsletter.subscribed",
    Schema.Struct(envelope),
  ),
  "fourthwall:fourthwall.thankyou.sent": projection(
    "fourthwall",
    "fourthwall.thankyou.sent",
    Schema.Struct({
      ...envelope,
      resource_id: text,
      name: text,
      contribution_id: text,
      contribution_type: text,
      message: text,
    }),
  ),
  "streamlabs:tip": projection("streamlabs", "tip", Schema.Struct(tip)),
  "streamelements:tip": projection("streamelements", "tip", Schema.Struct(tip)),
  "streamlabs:streamlabs.charity.donation": projection(
    "streamlabs",
    "streamlabs.charity.donation",
    Schema.Struct({
      ...tip,
      campaign_id: text,
      donation_id: text,
      formatted_amount: text,
      created_at: text,
    }),
  ),
} as const;
export function isSupporterEvent(
  id: string,
): id is keyof typeof supporterEventCatalog {
  return Object.hasOwn(supporterEventCatalog, id);
}
