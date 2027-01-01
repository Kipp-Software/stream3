import * as Schema from "effect/Schema";
import {
  isProviderTimestamp,
  providerInstantNanoseconds,
} from "./provider-time.ts";

const text = (max: number) =>
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(max));
const timestamp = Schema.String.check(
  Schema.isMaxLength(64),
  Schema.makeFilter(isProviderTimestamp),
);
const broadcaster = {
  broadcaster_user_id: text(100),
  broadcaster_user_login: text(100),
  broadcaster_user_name: text(200),
};
const identity = {
  ...broadcaster,
  moderator_user_id: text(100),
  moderator_user_login: text(100),
  moderator_user_name: text(200),
};
const shieldBegin = Schema.Struct({ ...identity, started_at: timestamp });
const shieldEnd = Schema.Struct({ ...identity, ended_at: timestamp });
const shoutout = Schema.Struct({
  ...identity,
  to_broadcaster_user_id: text(100),
  to_broadcaster_user_login: text(100),
  to_broadcaster_user_name: text(200),
  viewer_count: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
  ),
  started_at: timestamp,
  cooldown_ends_at: timestamp,
  target_cooldown_ends_at: timestamp,
});
const warnedUser = {
  user_id: text(100),
  user_login: text(100),
  user_name: text(200),
};
const roleChanged = Schema.Struct({ ...broadcaster, ...warnedUser });
const banEvent = Schema.Union([
  Schema.Struct({
    ...identity,
    ...warnedUser,
    reason: Schema.String.check(Schema.isMaxLength(2000)),
    banned_at: timestamp,
    is_permanent: Schema.Literal(true),
    ends_at: Schema.Null,
  }),
  Schema.Struct({
    ...identity,
    ...warnedUser,
    reason: Schema.String.check(Schema.isMaxLength(2000)),
    banned_at: timestamp,
    is_permanent: Schema.Literal(false),
    ends_at: timestamp,
  }),
]);
function basicUserAliases(fields: typeof roleChanged.Type) {
  return {
    user: fields.user_name,
    userName: fields.user_login,
    userId: fields.user_id,
    userType: "twitch",
    broadcastUser: fields.broadcaster_user_name,
    broadcastUserName: fields.broadcaster_user_login,
    broadcastUserId: fields.broadcaster_user_id,
  };
}
const warningAcknowledged = Schema.Struct({ ...broadcaster, ...warnedUser });
const warningSent = Schema.Struct({
  ...identity,
  ...warnedUser,
  reason: Schema.optional(
    Schema.NullOr(Schema.String.check(Schema.isMaxLength(2000))),
  ),
  chat_rules_cited: Schema.optional(
    Schema.NullOr(
      Schema.Array(Schema.String.check(Schema.isMaxLength(2000))).check(
        Schema.isMaxLength(100),
      ),
    ),
  ),
});
export type TwitchModerationType =
  | "channel.ban"
  | "channel.moderator.add"
  | "channel.moderator.remove"
  | "channel.vip.add"
  | "channel.vip.remove"
  | "channel.shield_mode.begin"
  | "channel.shield_mode.end"
  | "channel.shoutout.create"
  | "channel.warning.send"
  | "channel.warning.acknowledge";

/** Public operational fields only; unknown properties are excluded by Struct decoding. */
export function projectTwitchModeration(
  eventType: TwitchModerationType,
  payload: unknown,
) {
  switch (eventType) {
    case "channel.ban": {
      const fields = Schema.decodeUnknownSync(banEvent)(payload);
      const common = {
        ...fields,
        ...basicUserAliases(fields),
        createdAt: fields.banned_at,
        createdByDisplayName: fields.moderator_user_name,
        createdById: fields.moderator_user_id,
        createdByUsername: fields.moderator_user_login,
      };
      if (fields.is_permanent)
        return {
          eventType: "channel.ban.permanent" as const,
          userId: fields.user_id,
          fields: common,
        };
      const delta =
        providerInstantNanoseconds(fields.ends_at) -
        providerInstantNanoseconds(fields.banned_at);
      if (delta <= 0n)
        throw new Error("Twitch timeout end must follow its start.");
      const duration = Number(delta) / 1e9;
      return {
        eventType: "channel.ban.timeout" as const,
        userId: fields.user_id,
        fields: { ...common, duration },
      };
    }
    case "channel.moderator.add":
    case "channel.moderator.remove":
    case "channel.vip.add":
    case "channel.vip.remove": {
      const fields = Schema.decodeUnknownSync(roleChanged)(payload);
      return {
        eventType,
        userId: fields.user_id,
        fields: {
          ...fields,
          ...basicUserAliases(fields),
        },
      };
    }
    case "channel.warning.send": {
      const fields = Schema.decodeUnknownSync(warningSent)(payload);
      return { eventType, fields, userId: fields.user_id };
    }
    case "channel.warning.acknowledge": {
      const fields = Schema.decodeUnknownSync(warningAcknowledged)(payload);
      return { eventType, fields, userId: fields.user_id };
    }
    case "channel.shield_mode.begin": {
      const fields = Schema.decodeUnknownSync(shieldBegin)(payload);
      return { eventType, fields, userId: fields.moderator_user_id };
    }
    case "channel.shield_mode.end": {
      const fields = Schema.decodeUnknownSync(shieldEnd)(payload);
      return { eventType, fields, userId: fields.moderator_user_id };
    }
    case "channel.shoutout.create": {
      const fields = Schema.decodeUnknownSync(shoutout)(payload);
      return { eventType, fields, userId: fields.moderator_user_id };
    }
    default: {
      const unreachable: never = eventType;
      throw new Error(`Unsupported moderation event: ${String(unreachable)}`);
    }
  }
}
