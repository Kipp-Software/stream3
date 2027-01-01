import { normalizePatreon, patreonDefinitions } from "./patreon.ts";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import * as Schema from "effect/Schema";
import {
  type CustomEventDefinition,
  type WebhookHeaders,
  type PlatformEvent,
} from "@stream3/contracts";

import { RequestError } from "@stream3/workflows/errors";

const short = Schema.String.check(Schema.isMaxLength(500));
const id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200));
const optionalText = Schema.optional(Schema.NullOr(short));
const fourthwall = Schema.Struct({
  id,
  shopId: id,
  type: short,
  apiVersion: short,
  createdAt: short,
  testMode: Schema.Boolean,
  data: Schema.Unknown,
});
const money = Schema.Struct({
  value: Schema.Number.check(
    Schema.isFinite(),
    Schema.isGreaterThanOrEqualTo(0),
  ),
  currency: Schema.String.check(Schema.isPattern(/^[A-Z]{3}$/)),
});
const purchase = Schema.Struct({
  id,
  username: optionalText,
  message: Schema.optional(
    Schema.NullOr(Schema.String.check(Schema.isMaxLength(2000))),
  ),
  amounts: Schema.Struct({ total: money }),
});
export const fourthwallTypes = {
  ORDER_PLACED: "merch.order",
  ORDER_UPDATED: "fourthwall.order.updated",
  GIFT_PURCHASE: "fourthwall.gift.purchased",
  PRODUCT_CREATED: "fourthwall.product.created",
  PRODUCT_UPDATED: "fourthwall.product.updated",
  NEWSLETTER_SUBSCRIBED: "fourthwall.newsletter.subscribed",
  THANK_YOU_SENT: "fourthwall.thankyou.sent",
  GIFT_DRAW_STARTED: "fourthwall.gift.draw.started",
  GIFT_DRAW_ENDED: "fourthwall.gift.draw.ended",
  DONATION: "tip",
  SUBSCRIPTION_PURCHASED: "subscription",
  SUBSCRIPTION_CHANGED: "fourthwall.membership.changed",
  SUBSCRIPTION_EXPIRED: "fourthwall.membership.expired",
} as const;
const count = Schema.Number.check(
  Schema.isInt(),
  Schema.isGreaterThanOrEqualTo(0),
  Schema.isLessThanOrEqualTo(Number.MAX_SAFE_INTEGER),
);
const message = Schema.optional(
  Schema.NullOr(Schema.String.check(Schema.isMaxLength(2000))),
);
// Optional provider details are omitted when absent/null; malformed present values reject.
const detailText = Schema.String.check(Schema.isMaxLength(2000));
const optionalDetail = <S extends Schema.Top>(schema: S) =>
  Schema.optional(Schema.NullOr(schema));
const timestamp = short.check(
  Schema.makeFilter(
    (value) =>
      Number.isFinite(Date.parse(value)) && /(?:Z|[+-]\d\d:\d\d)$/.test(value),
  ),
);
const image = Schema.Struct({ url: detailText });
const images = Schema.Array(image).check(Schema.isMaxLength(100));
const stock = Schema.Union([
  Schema.Struct({ type: Schema.Literal("LIMITED"), inStock: count }),
  Schema.Struct({ type: Schema.Literal("UNLIMITED") }),
]);
const measure = Schema.Number.check(
  Schema.isFinite(),
  Schema.isGreaterThanOrEqualTo(0),
);
const dimensions = Schema.Struct({
  length: measure,
  width: measure,
  height: measure,
  unit: short,
});
const weight = Schema.Struct({ value: measure, unit: short });
const variantAttributes = Schema.Struct({
  description: short,
  color: optionalDetail(Schema.Struct({ name: short, swatch: short })),
  size: optionalDetail(Schema.Struct({ name: short })),
});
const variantDetails = {
  id,
  name: short,
  sku: short,
  unitPrice: money,
  attributes: variantAttributes,
  weight: optionalDetail(weight),
  dimensions: optionalDetail(dimensions),
};
const variant = Schema.Struct({
  ...variantDetails,
  stock,
  images: optionalDetail(images),
});
const membershipVariant = Schema.Struct({
  id,
  tierId: id,
  interval: Schema.Literals(["ANNUAL", "MONTHLY"]),
  amount: money,
  offerId: optionalDetail(id),
});
const membership = Schema.Struct({
  id,
  nickname: optionalText,
  createdAt: optionalDetail(timestamp),
  subscription: optionalDetail(
    Schema.Union([
      Schema.Struct({ type: Schema.Literal("NONE") }),
      Schema.Struct({
        type: Schema.Literals(["ACTIVE", "CANCELLED", "SUSPENDED"]),
        variant: membershipVariant,
      }),
    ]),
  ),
});
const variants = Schema.Array(variant).check(Schema.isMaxLength(100));
const product = Schema.Struct({
  id,
  name: short,
  slug: short,
  description: optionalDetail(detailText),
  state: optionalDetail(
    Schema.Struct({ type: Schema.Literals(["AVAILABLE", "SOLD_OUT"]) }),
  ),
  createdAt: optionalDetail(timestamp),
  updatedAt: optionalDetail(timestamp),
  images: optionalDetail(images),
  variants: optionalDetail(variants),
});
const giftOffer = Schema.Struct({
  id,
  name: short,
  slug: short,
  description: optionalDetail(detailText),
  primaryImage: optionalDetail(image),
});
const winner = Schema.Struct({
  username: optionalText,
  selectedAt: optionalDetail(timestamp),
});
const gift = Schema.Union([
  Schema.Struct({
    id,
    status: Schema.Literal("AVAILABLE"),
    winner: optionalDetail(winner),
  }),
  Schema.Struct({
    id,
    status: Schema.Literal("CANCELLED"),
    winner: optionalDetail(winner),
  }),
  Schema.Struct({
    id,
    status: Schema.Literal("REDEEMED"),
    orderId: id,
    orderFriendlyId: id,
    winner: optionalDetail(winner),
  }),
  Schema.Struct({
    id,
    status: Schema.Literal("CHANGED_TO_PROMOTION"),
    promotionId: id,
    winner: optionalDetail(winner),
  }),
]);
const drawGift = Schema.Union([
  gift,
  Schema.Struct({
    id,
    status: Schema.Literal("CHANGED_TO_GIFT_CARD"),
    giftCardId: id,
    winner: optionalDetail(winner),
  }),
]);
const draw = Schema.Struct({
  ...purchase.fields,
  amounts: Schema.Struct({ total: money, subtotal: optionalDetail(money) }),
  type: Schema.Literals(["INITIAL", "REDO"]),
  giveawayId: id,
  giveawayFriendlyId: optionalDetail(id),
  durationSeconds: count,
  createdAt: optionalDetail(timestamp),
  offer: giftOffer,
  gifts: optionalDetail(Schema.Array(drawGift).check(Schema.isMaxLength(100))),
});
const giftPurchase = Schema.Struct({
  ...purchase.fields,
  amounts: Schema.Struct({
    total: money,
    subtotal: optionalDetail(money),
    tax: optionalDetail(money),
    prepaidShipping: optionalDetail(money),
  }),
  quantity: count,
  friendlyId: optionalDetail(id),
  createdAt: optionalDetail(timestamp),
  offer: giftOffer,
  gifts: optionalDetail(Schema.Array(gift).check(Schema.isMaxLength(100))),
});
const orderOffer = Schema.Struct({
  ...giftOffer.fields,
  variant: Schema.Struct({ ...variantDetails, quantity: count, price: money }),
});
const order = Schema.Struct({
  ...purchase.fields,
  status: optionalDetail(short),
  createdAt: optionalDetail(timestamp),
  updatedAt: optionalDetail(timestamp),
  friendlyId: optionalDetail(id),
  checkoutId: optionalDetail(id),
  source: optionalDetail(Schema.Struct({ type: short })),
  amounts: Schema.Struct({
    total: money,
    subtotal: optionalDetail(money),
    shipping: optionalDetail(money),
    tax: optionalDetail(money),
    donation: optionalDetail(money),
    discount: optionalDetail(money),
  }),
  offers: optionalDetail(
    Schema.Array(orderOffer).check(Schema.isMaxLength(100)),
  ),
});
const orderUpdate = Schema.Struct({
  order: Schema.Struct({ ...order.fields, status: short }),
  update: Schema.Struct({
    type: Schema.Literals(["STATUS", "SHIPPING.ADDRESS", "EMAIL"]),
  }),
});
// The current provider OpenAPI explicitly declares a page here, unlike PRODUCT_CREATED.
const productUpdate = Schema.Struct({
  product: Schema.Struct({
    results: Schema.Array(product).check(Schema.isMaxLength(100)),
    total: Schema.optional(count),
  }),
});
const jsonProjection = (value: unknown) =>
  JSON.stringify(value, (_key, item: unknown) =>
    item === null ? undefined : item,
  );
const variantProjection = (
  entry: (typeof orderOffer.Type)["variant"] | typeof variant.Type,
) => ({
  id: entry.id,
  name: entry.name,
  sku: entry.sku,
  unit_price: entry.unitPrice.value,
  currency: entry.unitPrice.currency,
  attribute_description: entry.attributes.description,
  ...(entry.attributes.color != null
    ? {
        color: entry.attributes.color.name,
        color_swatch: entry.attributes.color.swatch,
      }
    : {}),
  ...(entry.attributes.size != null
    ? { size: entry.attributes.size.name }
    : {}),
  ...(entry.weight != null
    ? { weight: entry.weight.value, weight_unit: entry.weight.unit }
    : {}),
  ...(entry.dimensions != null
    ? {
        dimension_length: entry.dimensions.length,
        dimension_width: entry.dimensions.width,
        dimension_height: entry.dimensions.height,
        dimension_unit: entry.dimensions.unit,
      }
    : {}),
});
const productProjection = (item: typeof product.Type) => ({
  id: item.id,
  name: item.name,
  slug: item.slug,
  ...(item.description != null ? { description: item.description } : {}),
  ...(item.state != null ? { state: item.state.type } : {}),
  ...(item.createdAt != null ? { created_at: item.createdAt } : {}),
  ...(item.updatedAt != null ? { updated_at: item.updatedAt } : {}),
  ...(item.images != null
    ? { images: item.images.map((entry) => entry.url) }
    : {}),
  ...(item.variants != null
    ? {
        variants: item.variants.map((entry) => ({
          ...variantProjection(entry),
          stock_type: entry.stock.type,
          ...(entry.stock.type === "LIMITED"
            ? { stock: entry.stock.inStock }
            : {}),
          ...(entry.images?.[0] != null ? { image: entry.images[0].url } : {}),
        })),
      }
    : {}),
});
// A separate keyed collection keeps product pages within the shared depth limit.
const variantImages = (items: readonly (typeof product.Type)[]) =>
  items.flatMap((item) =>
    (item.variants ?? []).flatMap((entry) =>
      entry.images == null
        ? []
        : [
            {
              product_id: item.id,
              variant_id: entry.id,
              urls: entry.images.map((image) => image.url),
            },
          ],
    ),
  );
const orderOffers = (items: readonly (typeof orderOffer.Type)[]) =>
  items.map((item) => ({
    product_id: item.id,
    product_name: item.name,
    product_slug: item.slug,
    ...(item.description != null
      ? { product_description: item.description }
      : {}),
    ...(item.primaryImage != null ? { image: item.primaryImage.url } : {}),
    ...variantProjection(item.variant),
    quantity: item.variant.quantity,
    line_price: item.variant.price.value,
    line_currency: item.variant.price.currency,
  }));
const giftOfferProjection = (offer: typeof giftOffer.Type) => ({
  product_id: offer.id,
  product_name: offer.name,
  product_slug: offer.slug,
  ...(offer.description != null
    ? { product_description: offer.description }
    : {}),
  ...(offer.primaryImage != null
    ? { product_image_url: offer.primaryImage.url }
    : {}),
});
const thankYou = Schema.Struct({
  id,
  contribution: Schema.Struct({
    id,
    type: Schema.Literals([
      "ORDER",
      "DONATION",
      "GIFT_PURCHASE",
      "MEMBERSHIP_PAYMENT_CHARGE",
    ]),
    supporter: Schema.Struct({ username: optionalText, message }),
  }),
});
const commonSample =
  '"name": string, "detail": string, "event_id": string, "shop_id": string, "event_created_at": string, "is_test": boolean';
const membershipSample =
  '"member_id": string, "created_at": string, "subscription_type": string, "variant_id": string, "tier_id": string, "interval": string, "membership_amount": number, "membership_currency": string, "offer_id": string';
const paymentSample =
  '"amount": number, "currency": string, "message": string, "resource_id": string';
const fourthwallDefinition = (
  type: string,
  label: string,
  fields: string,
  structuredFields?: CustomEventDefinition["structuredFields"],
): CustomEventDefinition => ({
  type,
  label,
  sample: `{${commonSample}${fields ? `, ${fields}` : ""}}`,
  mapping: { name: "name", detail: "detail" },
  ...(structuredFields ? { structuredFields } : {}),
});
export const signedWebhookDefinitions = {
  patreon: patreonDefinitions,
  fourthwall: [
    {
      ...fourthwallDefinition(
        "subscription",
        "Fourthwall subscription purchased",
        membershipSample,
      ),
      activityType: "subscription" as const,
    },
    fourthwallDefinition(
      "merch.order",
      "Fourthwall order placed",
      `${paymentSample}, "status": string`,
      { offers: "array" },
    ),
    fourthwallDefinition(
      "fourthwall.membership.changed",
      "Fourthwall subscription changed",
      membershipSample,
    ),
    fourthwallDefinition(
      "fourthwall.membership.expired",
      "Fourthwall subscription expired",
      membershipSample,
    ),
    fourthwallDefinition(
      "fourthwall.order.updated",
      "Fourthwall order updated",
      `${paymentSample}, "status": string, "update_type": string, "created_at": string, "updated_at": string, "friendly_id": string, "checkout_id": string, "order_source": string`,
      { amounts: "object", offers: "array" },
    ),
    fourthwallDefinition(
      "fourthwall.gift.purchased",
      "Fourthwall gift purchase",
      `${paymentSample}, "quantity": number, "product_id": string, "product_name": string, "product_slug": string, "product_description": string, "product_image_url": string, "created_at": string, "friendly_id": string`,
      { amounts: "object", gifts: "array" },
    ),
    fourthwallDefinition(
      "fourthwall.product.created",
      "Fourthwall product created",
      '"product_id": string, "slug": string, "description": string, "state": string, "created_at": string, "updated_at": string',
      { images: "array", variants: "array", variant_images: "array" },
    ),
    fourthwallDefinition(
      "fourthwall.product.updated",
      "Fourthwall product updated",
      '"product_count": number',
      { products: "array", variant_images: "array" },
    ),
    fourthwallDefinition(
      "fourthwall.newsletter.subscribed",
      "Fourthwall newsletter subscribed",
      "",
    ),
    fourthwallDefinition(
      "fourthwall.thankyou.sent",
      "Fourthwall thank you sent",
      '"resource_id": string, "contribution_id": string, "contribution_type": string, "message": string',
    ),
    ...["started", "ended"].map((state) =>
      fourthwallDefinition(
        `fourthwall.gift.draw.${state}`,
        `Fourthwall gift draw ${state}`,
        `${paymentSample}, "draw_type": string, "giveaway_id": string, "duration_seconds": number, "product_id": string, "product_name": string, "product_slug": string, "product_description": string, "product_image_url": string, "created_at": string, "friendly_id": string`,
        { amounts: "object", gifts: "array" },
      ),
    ),
  ],
};
function verify(
  provider: "patreon" | "fourthwall",
  body: string,
  key: string,
  headers: WebhookHeaders,
) {
  const signature =
    provider === "patreon"
      ? headers.patreonSignature
      : headers.fourthwallSignature;
  const expected = createHmac(provider === "patreon" ? "md5" : "sha256", key)
    .update(body)
    .digest(provider === "patreon" ? "hex" : "base64");
  if (
    !signature ||
    signature.length !== expected.length ||
    !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))
  )
    throw new RequestError("Webhook signature verification failed", 401);
}
/** Project only supporter display fields. Emails, addresses and payment objects never enter the durable inbox. */
function normalizeSignedEvent(
  provider: "patreon" | "fourthwall",
  body: string,
  sourceId: string,
  key: string,
  headers: WebhookHeaders,
  now = Date.now(),
): PlatformEvent | null {
  verify(provider, body, key, headers);
  if (provider === "patreon")
    return normalizePatreon(body, sourceId, headers.patreonEvent, now);
  const envelope = Schema.decodeUnknownSync(fourthwall)(JSON.parse(body));
  if (!Object.hasOwn(fourthwallTypes, envelope.type)) return null;
  if (envelope.apiVersion !== "V1")
    throw new RequestError("Unsupported Fourthwall webhook API version");
  const observedAt = Date.parse(envelope.createdAt);
  if (
    !Number.isFinite(observedAt) ||
    !/(?:Z|[+-]\d\d:\d\d)$/.test(envelope.createdAt)
  )
    throw new RequestError("Invalid Fourthwall timestamp");
  const type = fourthwallTypes[envelope.type as keyof typeof fourthwallTypes];
  const base = {
    id: `fourthwall:${createHash("sha256").update(envelope.id).digest("hex")}`,
    sourceId,
    type,
    observedAt,
    test: envelope.testMode,
  };
  const publicBase = {
    event_id: envelope.id,
    shop_id: envelope.shopId,
    event_created_at: envelope.createdAt,
    is_test: envelope.testMode,
    detail: envelope.type,
  };
  const payment = (data: typeof purchase.Type) => ({
    name: data.username || "Fourthwall supporter",
    amount: data.amounts.total.value,
    currency: data.amounts.total.currency,
    message: data.message ?? "",
    resource_id: data.id,
  });
  const eventType = envelope.type as keyof typeof fourthwallTypes;
  switch (eventType) {
    case "ORDER_PLACED": {
      const data = Schema.decodeUnknownSync(order)(envelope.data);
      return {
        ...base,
        payload: {
          ...publicBase,
          ...payment(data),
          detail: "Fourthwall shop order",
          ...(data.status != null ? { status: data.status } : {}),
          ...(data.offers != null ? { offers: orderOffers(data.offers) } : {}),
        },
      };
    }
    case "DONATION": {
      const data = Schema.decodeUnknownSync(purchase)(envelope.data);
      return {
        ...base,
        payload: {
          ...publicBase,
          ...payment(data),
          detail: "Fourthwall donation",
        },
      };
    }
    case "ORDER_UPDATED": {
      const data = Schema.decodeUnknownSync(orderUpdate)(envelope.data);
      return {
        ...base,
        payload: {
          ...publicBase,
          ...payment(data.order),
          status: data.order.status,
          update_type: data.update.type,
          ...(data.order.offers != null
            ? { offers: orderOffers(data.order.offers) }
            : {}),
          ...(data.order.createdAt != null
            ? { created_at: data.order.createdAt }
            : {}),
          ...(data.order.updatedAt != null
            ? { updated_at: data.order.updatedAt }
            : {}),
          ...(data.order.friendlyId != null
            ? { friendly_id: data.order.friendlyId }
            : {}),
          ...(data.order.checkoutId != null
            ? { checkout_id: data.order.checkoutId }
            : {}),
          ...(data.order.source != null
            ? { order_source: data.order.source.type }
            : {}),
          amounts_json: jsonProjection(data.order.amounts),
          amounts: JSON.parse(jsonProjection(data.order.amounts)),
        },
      };
    }
    case "GIFT_PURCHASE": {
      const data = Schema.decodeUnknownSync(giftPurchase)(envelope.data);
      return {
        ...base,
        payload: {
          ...publicBase,
          ...payment(data),
          quantity: data.quantity,
          ...(data.friendlyId != null ? { friendly_id: data.friendlyId } : {}),
          ...giftOfferProjection(data.offer),
          ...(data.createdAt != null ? { created_at: data.createdAt } : {}),
          amounts_json: jsonProjection(data.amounts),
          amounts: JSON.parse(jsonProjection(data.amounts)),
          ...(data.gifts != null
            ? {
                gifts_json: jsonProjection(data.gifts),
                gifts: JSON.parse(jsonProjection(data.gifts)),
              }
            : {}),
        },
      };
    }
    case "GIFT_DRAW_STARTED":
    case "GIFT_DRAW_ENDED": {
      const data = Schema.decodeUnknownSync(draw)(envelope.data);
      return {
        ...base,
        payload: {
          ...publicBase,
          ...payment(data),
          draw_type: data.type,
          giveaway_id: data.giveawayId,
          ...(data.giveawayFriendlyId != null
            ? { friendly_id: data.giveawayFriendlyId }
            : {}),
          duration_seconds: data.durationSeconds,
          ...giftOfferProjection(data.offer),
          ...(data.createdAt != null ? { created_at: data.createdAt } : {}),
          amounts_json: jsonProjection(data.amounts),
          amounts: JSON.parse(jsonProjection(data.amounts)),
          ...(data.gifts != null
            ? {
                gifts_json: jsonProjection(data.gifts),
                gifts: JSON.parse(jsonProjection(data.gifts)),
              }
            : {}),
        },
      };
    }
    case "PRODUCT_CREATED": {
      const data = Schema.decodeUnknownSync(product)(envelope.data);
      return {
        ...base,
        payload: {
          ...publicBase,
          name: data.name,
          product_id: data.id,
          slug: data.slug,
          ...(data.description != null
            ? { description: data.description }
            : {}),
          ...(data.state != null ? { state: data.state.type } : {}),
          ...(data.createdAt != null ? { created_at: data.createdAt } : {}),
          ...(data.updatedAt != null ? { updated_at: data.updatedAt } : {}),
          ...(data.images != null
            ? {
                images: data.images.map((entry) => entry.url),
                images_json: jsonProjection(
                  data.images.map((entry) => entry.url),
                ),
              }
            : {}),
          ...(data.variants != null
            ? {
                variant_images: variantImages([data]),
                variants: productProjection(data).variants,
                variants_json: jsonProjection(productProjection(data).variants),
              }
            : {}),
        },
      };
    }
    case "PRODUCT_UPDATED": {
      const data = Schema.decodeUnknownSync(productUpdate)(envelope.data);
      const products = jsonProjection(
        data.product.results.map(productProjection),
      );
      return {
        ...base,
        payload: {
          ...publicBase,
          name: "Fourthwall products",
          product_count: data.product.results.length,
          products_json: products,
          products: JSON.parse(products),
          variant_images: variantImages(data.product.results),
        },
      };
    }
    case "NEWSLETTER_SUBSCRIBED": {
      // Only the envelope is public: newsletter data contains a private email address.
      Schema.decodeUnknownSync(Schema.Struct({}))(envelope.data);
      return {
        ...base,
        payload: { ...publicBase, name: "Fourthwall newsletter subscriber" },
      };
    }
    case "THANK_YOU_SENT": {
      const data = Schema.decodeUnknownSync(thankYou)(envelope.data);
      return {
        ...base,
        payload: {
          ...publicBase,
          name: data.contribution.supporter.username || "Fourthwall supporter",
          resource_id: data.id,
          contribution_id: data.contribution.id,
          contribution_type: data.contribution.type,
          message: data.contribution.supporter.message ?? "",
        },
      };
    }
    case "SUBSCRIPTION_PURCHASED":
    case "SUBSCRIPTION_CHANGED":
    case "SUBSCRIPTION_EXPIRED": {
      const data = Schema.decodeUnknownSync(membership)(envelope.data);
      return {
        ...base,
        payload: {
          ...publicBase,
          name: data.nickname || "Fourthwall member",
          member_id: data.id,
          ...(data.createdAt != null ? { created_at: data.createdAt } : {}),
          ...(data.subscription != null
            ? {
                subscription_type: data.subscription.type,
                ...(data.subscription.type !== "NONE"
                  ? {
                      variant_id: data.subscription.variant.id,
                      tier_id: data.subscription.variant.tierId,
                      interval: data.subscription.variant.interval,
                      membership_amount: data.subscription.variant.amount.value,
                      membership_currency:
                        data.subscription.variant.amount.currency,
                      ...(data.subscription.variant.offerId != null
                        ? { offer_id: data.subscription.variant.offerId }
                        : {}),
                    }
                  : {}),
              }
            : {}),
        },
      };
    }
  }
}

/** Bounds both raw collections and legacy JSON aliases before durable relay admission. */
export function normalizeSignedWebhook(
  provider: "patreon" | "fourthwall",
  body: string,
  sourceId: string,
  key: string,
  headers: WebhookHeaders,
  now = Date.now(),
): PlatformEvent | null {
  const event = normalizeSignedEvent(
    provider,
    body,
    sourceId,
    key,
    headers,
    now,
  );
  if (
    event &&
    new TextEncoder().encode(JSON.stringify(event.payload)).byteLength > 64000
  )
    throw new RequestError("Normalized webhook payload exceeds 64 KB");
  return event;
}
