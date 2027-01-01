import {
  kickBroadcasterProfileFields,
  kickAudienceLoginFields,
  kickBroadcasterAliases,
  kickAudienceUserAliases,
} from "./kick-audience-identity.ts";
import * as Schema from "effect/Schema";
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
  moderator: person,
  banned_user: Schema.Struct({ ...person.fields, ...kickAudienceLoginFields }),
  metadata: Schema.Struct({
    reason: Schema.String.check(Schema.isMaxLength(2000)),
    created_at: timestamp,
    expires_at: Schema.NullOr(timestamp),
  }),
});

export class KickModerationPayloadError extends Error {
  constructor() {
    super(
      "Kick moderation notification has invalid or unsupported public fields",
    );
    this.name = "KickModerationPayloadError";
  }
}

/** One provider notification becomes one public event. Envelope identity belongs to intake. */
export function projectKickModeration(payload: unknown) {
  let userFields: ReturnType<typeof kickAudienceUserAliases>;
  let value: typeof payloadSchema.Type;
  try {
    value = Schema.decodeUnknownSync(payloadSchema)(payload);
    userFields = kickAudienceUserAliases(value.banned_user);
  } catch {
    // Schema diagnostics can contain private payload values; never propagate them.
    throw new KickModerationPayloadError();
  }
  const { broadcaster, moderator, banned_user: user, metadata } = value;
  const fields = {
    ...kickBroadcasterAliases(broadcaster),
    ...userFields,
    user_id: String(user.user_id),
    user_name: user.username,
    moderator_user_id: String(moderator.user_id),
    moderator_username: moderator.username,
    reason: metadata.reason,
    created_at: metadata.created_at,
    expires_at: metadata.expires_at,
  };
  if (metadata.expires_at === null)
    return {
      eventType: "stream3.kick.user.banned" as const,
      userId: fields.user_id,
      fields,
    };
  const duration =
    (Date.parse(metadata.expires_at) - Date.parse(metadata.created_at)) / 1000;
  if (!Number.isFinite(duration) || duration <= 0)
    throw new KickModerationPayloadError();
  return {
    eventType: "stream3.kick.user.timed_out" as const,
    userId: fields.user_id,
    fields: { ...fields, duration_seconds: duration },
  };
}
