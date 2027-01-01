import { createHash } from "node:crypto";
import * as Schema from "effect/Schema";
import {
  StructuredEventFieldsSchema,
  type CustomEventDefinition,
  type PlatformEvent,
} from "@stream3/contracts";
const short = Schema.String.check(Schema.isMaxLength(500));
const id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200));
const optionalText = Schema.optional(Schema.NullOr(short));
const optionalCents = Schema.optional(
  Schema.NullOr(
    Schema.Number.check(
      Schema.isInt(),
      Schema.isGreaterThanOrEqualTo(0),
      Schema.isLessThanOrEqualTo(Number.MAX_SAFE_INTEGER),
    ),
  ),
);
const optionalFlag = Schema.optional(Schema.NullOr(Schema.Boolean));
const reference = <T extends string>(type: T) =>
  Schema.Struct({ id, type: Schema.Literal(type) });
const tierReference = reference("tier");
const userReference = reference("user");
const publicText = Schema.optional(
  Schema.NullOr(Schema.String.check(Schema.isMaxLength(2000))),
);
const publicUrl = (allowRootRelative = false) =>
  Schema.optional(
    Schema.NullOr(
      Schema.String.check(
        Schema.isMaxLength(2000),
        Schema.makeFilter((value) => {
          if (value === "") return true;
          if (
            /\s|\\/.test(value) ||
            value
              .split("")
              .some(
                (char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127,
              )
          )
            return false;
          try {
            const relative = value.startsWith("/");
            if (relative && (!allowRootRelative || value.startsWith("//")))
              return false;
            const url = relative
              ? new URL(value, "https://www.patreon.com")
              : new URL(value);
            return (
              ["http:", "https:"].includes(url.protocol) &&
              !url.username &&
              !url.password
            );
          } catch {
            return false;
          }
        }),
      ),
    ),
  );
const tierAttributes = Schema.Struct({
  title: publicText,
  description: publicText,
  amount_cents: optionalCents,
  created_at: optionalText,
  edited_at: optionalText,
  published_at: optionalText,
  unpublished_at: optionalText,
  published: optionalFlag,
  requires_shipping: optionalFlag,
  patron_count: optionalCents,
  post_count: optionalCents,
  remaining: optionalCents,
  user_limit: optionalCents,
  discord_role_ids: Schema.optional(
    Schema.NullOr(Schema.Array(id).check(Schema.isMaxLength(100))),
  ),
  image_url: publicUrl(),
  url: publicUrl(true),
});
const userAttributes = Schema.Struct({
  first_name: optionalText,
  last_name: optionalText,
  full_name: optionalText,
  about: publicText,
  created: optionalText,
  is_creator: optionalFlag,
  image_url: publicUrl(),
  thumb_url: publicUrl(),
  url: publicUrl(),
});
const patreon = Schema.Struct({
  data: Schema.Struct({
    id,
    type: Schema.Literal("member"),
    attributes: Schema.Struct({
      full_name: optionalText,
      patron_status: optionalText,
      last_charge_status: optionalText,
      currently_entitled_amount_cents: optionalCents,
      campaign_lifetime_support_cents: optionalCents,
      will_pay_amount_cents: optionalCents,
      is_free_trial: optionalFlag,
      is_gifted: optionalFlag,
      last_charge_date: optionalText,
      next_charge_date: optionalText,
      pledge_relationship_start: optionalText,
    }),
    relationships: Schema.optional(
      Schema.Struct({
        currently_entitled_tiers: Schema.optional(
          Schema.Struct({
            data: Schema.NullOr(
              Schema.Array(tierReference).check(Schema.isMaxLength(100)),
            ),
          }),
        ),
        user: Schema.optional(
          Schema.Struct({ data: Schema.NullOr(userReference) }),
        ),
      }),
    ),
  }),
  included: Schema.optional(
    Schema.Array(Schema.Unknown).check(Schema.isMaxLength(200)),
  ),
});
const patreonTypes = {
  "members:create": "patreon.member.created",
  "members:update": "patreon.member.updated",
  "members:delete": "patreon.member.deleted",
  "members:pledge:create": "patreon.pledge.created",
  "members:pledge:update": "patreon.pledge.updated",
  "members:pledge:delete": "patreon.pledge.deleted",
} as const;
const definition = (type: string): CustomEventDefinition => ({
  type,
  label: type.split(".").join(" "),
  sample:
    '{"name": string, "detail": string, "member_id": string, "patron_status": string, "last_charge_status": string, "entitled_amount_cents": number, "campaign_lifetime_support_cents": number, "will_pay_amount_cents": number, "is_free_trial": boolean, "is_gifted": boolean, "last_charge_date": string, "next_charge_date": string, "pledge_relationship_start": string}',
  mapping: { name: "name", detail: "detail" },
  structuredFields: { entitled_tiers: "array", patron: "object" },
});

export const patreonDefinitions = Object.values(patreonTypes).map(definition);
/** Called only after authenticating the original raw body. */
export function normalizePatreon(
  body: string,
  sourceId: string,
  triggerName: string | undefined,
  now: number,
): PlatformEvent | null {
  const trigger = triggerName;
  if (!trigger || !Object.hasOwn(patreonTypes, trigger)) return null;
  const type = patreonTypes[trigger as keyof typeof patreonTypes];
  if (Buffer.byteLength(body) > 65536)
    throw new Error("Patreon webhook exceeds 64 KiB");
  const { data, included = [] } = Schema.decodeUnknownSync(patreon)(
    JSON.parse(body),
  );
  // Only related resources may contribute fields. Unrelated included data is ignored.
  const joined = (ref: { id: string; type: "tier" | "user" }) => {
    const matches = included.filter(
      (value) =>
        value &&
        typeof value === "object" &&
        !Array.isArray(value) &&
        (value as Record<string, unknown>).id === ref.id &&
        (value as Record<string, unknown>).type === ref.type,
    ) as Record<string, unknown>[];
    if (matches.length > 1)
      throw new Error("Duplicate related Patreon resource");
    const attributes = matches[0]?.attributes;
    if (attributes == null) return ref;
    const projected =
      ref.type === "tier"
        ? Schema.decodeUnknownSync(tierAttributes)(attributes)
        : Schema.decodeUnknownSync(userAttributes)(attributes);
    return { ...ref, attributes: projected };
  };
  const tiers = data.relationships?.currently_entitled_tiers?.data;
  if (tiers && new Set(tiers.map((tier) => tier.id)).size !== tiers.length)
    throw new Error("Duplicate Patreon tier entitlement");
  const patron = data.relationships?.user?.data;
  const structured = Schema.decodeUnknownSync(StructuredEventFieldsSchema)({
    ...(tiers == null ? {} : { entitled_tiers: tiers.map(joined) }),
    ...(patron == null ? {} : { patron: joined(patron) }),
  });
  return {
    id: `patreon:${createHash("sha256").update(trigger).update("\0").update(body).digest("hex")}`,
    sourceId,
    type,
    observedAt: now,
    payload: {
      ...structured,
      name: data.attributes.full_name || "Patreon member",
      detail: trigger,
      member_id: data.id,
      patron_status: data.attributes.patron_status ?? "",
      last_charge_status: data.attributes.last_charge_status ?? "",
      entitled_amount_cents:
        data.attributes.currently_entitled_amount_cents ?? null,
      campaign_lifetime_support_cents:
        data.attributes.campaign_lifetime_support_cents ?? null,
      will_pay_amount_cents: data.attributes.will_pay_amount_cents ?? null,
      is_free_trial: data.attributes.is_free_trial ?? null,
      is_gifted: data.attributes.is_gifted ?? null,
      last_charge_date: data.attributes.last_charge_date ?? null,
      next_charge_date: data.attributes.next_charge_date ?? null,
      pledge_relationship_start:
        data.attributes.pledge_relationship_start ?? null,
    },
  };
}
