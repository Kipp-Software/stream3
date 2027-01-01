import {
  kickBroadcasterProfileFields,
  kickAudienceLoginFields,
  kickBroadcasterAliases,
  kickAudienceUserAliases,
} from "./kick-audience-identity.ts";
import * as Schema from "effect/Schema";
import { StructuredEventFieldsSchema } from "@stream3/contracts";
import { isProviderTimestamp } from "./provider-time.ts";

const timestamp = Schema.String.check(
  Schema.isMaxLength(64),
  Schema.makeFilter(isProviderTimestamp),
);
const person = Schema.Struct({
  is_anonymous: Schema.Literal(false),
  user_id: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
  ),
  username: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
});
const payloadSchema = Schema.Struct({
  broadcaster: Schema.Struct({
    ...person.fields,
    ...kickBroadcasterProfileFields,
  }),
  gifter: Schema.Union([
    Schema.Struct({ ...person.fields, ...kickAudienceLoginFields }),
    Schema.Struct({
      is_anonymous: Schema.Literal(true),
      user_id: Schema.Null,
      username: Schema.Null,
    }),
  ]),
  giftees: Schema.Array(person).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(100),
  ),
  created_at: timestamp,
  expires_at: timestamp,
});

export class KickGiftsPayloadError extends Error {
  constructor() {
    super(
      "Kick gift notification has invalid or unsupported public fields (at most 100 unique recipients)",
    );
    this.name = "KickGiftsPayloadError";
  }
}

/** Preserve one provider envelope and recipient order; never synthesize recipient events. */
export function projectKickGifts(payload: unknown) {
  let userFields: ReturnType<typeof kickAudienceUserAliases>;
  let value: typeof payloadSchema.Type;
  try {
    value = Schema.decodeUnknownSync(payloadSchema)(payload);
    userFields = kickAudienceUserAliases(
      value.gifter.is_anonymous ? null : value.gifter,
    );
  } catch {
    throw new KickGiftsPayloadError();
  }
  if (
    new Set(value.giftees.map((user) => user.user_id)).size !==
      value.giftees.length ||
    Date.parse(value.expires_at) <= Date.parse(value.created_at)
  )
    throw new KickGiftsPayloadError();
  const recipients = value.giftees.map((user) => ({
    user_id: String(user.user_id),
    user_name: user.username,
  }));
  try {
    Schema.decodeUnknownSync(StructuredEventFieldsSchema)({ recipients });
  } catch {
    throw new KickGiftsPayloadError();
  }
  return {
    broadcasterId: String(value.broadcaster.user_id),
    gifter: value.gifter.is_anonymous
      ? null
      : {
          userId: String(value.gifter.user_id),
          userName: value.gifter.username,
        },
    quantity: recipients.length,
    recipients,
    fields: {
      ...kickBroadcasterAliases(value.broadcaster),
      ...userFields,
      gift_kind:
        recipients.length === 1 ? ("single" as const) : ("mass" as const),
      anonymous: value.gifter.is_anonymous,
      created_at: value.created_at,
      expires_at: value.expires_at,
      ...(recipients.length === 1
        ? {
            recipient_user_id: recipients[0]!.user_id,
            recipient_user_name: recipients[0]!.user_name,
          }
        : {}),
    },
  };
}
