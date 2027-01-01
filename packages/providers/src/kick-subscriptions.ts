import {
  kickBroadcasterProfileFields,
  kickAudienceLoginFields,
  kickBroadcasterAliases,
  kickAudienceUserAliases,
} from "./kick-audience-identity.ts";
import * as Schema from "effect/Schema";
import { isProviderTimestamp } from "./provider-time.ts";

const person = Schema.Struct({
  is_anonymous: Schema.Literal(false),
  user_id: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
  ),
  username: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
});
const timestamp = Schema.String.check(
  Schema.isMaxLength(64),
  Schema.makeFilter(isProviderTimestamp),
);
const subscription = Schema.Struct({
  broadcaster: Schema.Struct({
    ...person.fields,
    ...kickBroadcasterProfileFields,
  }),
  subscriber: Schema.Struct({ ...person.fields, ...kickAudienceLoginFields }),
  duration: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
  ),
  created_at: timestamp,
  expires_at: timestamp,
});
export class KickSubscriptionPayloadError extends Error {
  constructor() {
    super(
      "Kick subscription notification has invalid or unsupported public fields",
    );
    this.name = "KickSubscriptionPayloadError";
  }
}

/** Provider duration is preserved without inferring a cumulative month count. */
export function projectKickSubscription(payload: unknown) {
  let userFields: ReturnType<typeof kickAudienceUserAliases>;
  let value: typeof subscription.Type;
  try {
    value = Schema.decodeUnknownSync(subscription)(payload);
    userFields = kickAudienceUserAliases(value.subscriber);
  } catch {
    throw new KickSubscriptionPayloadError();
  }
  if (Date.parse(value.expires_at) <= Date.parse(value.created_at))
    throw new KickSubscriptionPayloadError();
  return {
    broadcasterId: String(value.broadcaster.user_id),
    subscriber: {
      userId: String(value.subscriber.user_id),
      userName: value.subscriber.username,
    },
    fields: {
      ...kickBroadcasterAliases(value.broadcaster),
      ...userFields,
      duration: value.duration,
      created_at: value.created_at,
      expires_at: value.expires_at,
    },
  };
}
