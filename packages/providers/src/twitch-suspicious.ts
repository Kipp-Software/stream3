import * as Schema from "effect/Schema";
const text = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const identity = (max: number) => text(max).check(Schema.isMinLength(1));
const list = <S extends Schema.Top>(item: S) =>
  Schema.Array(item).check(Schema.isMaxLength(100));
const optional = <S extends Schema.Top>(item: S) =>
  Schema.optional(Schema.NullOr(item));
const integer = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
const wireInteger = Schema.Union([
  integer,
  text(16).check(Schema.isPattern(/^[0-9]{1,16}$/)),
]);
const common = {
  broadcaster_user_id: identity(100),
  broadcaster_user_login: identity(100),
  broadcaster_user_name: identity(200),
  user_id: identity(100),
  user_login: identity(100),
  user_name: identity(200),
  low_trust_status: Schema.Literals([
    "none",
    "active_monitoring",
    "restricted",
  ]),
};
const updateSchema = Schema.Struct({
  ...common,
  moderator_user_id: identity(100),
  moderator_user_login: identity(100),
  moderator_user_name: identity(200),
});
const fragment = Schema.Struct({
  type: Schema.Literals(["text", "emote", "cheermote"]),
  text: text(2000),
  emote: optional(
    Schema.Struct({ id: identity(100), emote_set_id: identity(100) }),
  ),
  cheermote: optional(
    Schema.Struct({ prefix: text(200), bits: wireInteger, tier: wireInteger }),
  ),
});
const messageSchema = Schema.Struct({
  ...common,
  shared_ban_channel_ids: list(identity(100)),
  types: list(
    Schema.Literals([
      "manually_added",
      "ban_evader",
      "banned_in_shared_channel",
    ]),
  ),
  ban_evasion_evaluation: Schema.Literals(["unknown", "possible", "likely"]),
  message: Schema.Struct({
    message_id: identity(512),
    text: text(2000),
    fragments: list(fragment),
  }),
});
// The reference table specifies strings, while Twitch's example uses numbers.
const canonicalInteger = (value: string | number) =>
  Schema.decodeUnknownSync(integer)(
    typeof value === "string" ? Number(value) : value,
  );
export function projectTwitchSuspicious(
  type: "channel.suspicious_user.update" | "channel.suspicious_user.message",
  payload: unknown,
) {
  const fields =
    type === "channel.suspicious_user.update"
      ? Schema.decodeUnknownSync(updateSchema)(payload)
      : (() => {
          const value = Schema.decodeUnknownSync(messageSchema)(payload);
          return {
            ...value,
            message: {
              ...value.message,
              fragments: value.message.fragments.map((part) => ({
                ...part,
                ...(part.cheermote == null
                  ? {}
                  : {
                      cheermote: {
                        ...part.cheermote,
                        bits: canonicalInteger(part.cheermote.bits),
                        tier: canonicalInteger(part.cheermote.tier),
                      },
                    }),
              })),
            },
          };
        })();
  const aliases = {
    user: fields.user_name,
    userName: fields.user_login,
    userId: fields.user_id,
    userType: "twitch",
    broadcastUser: fields.broadcaster_user_name,
    broadcastUserName: fields.broadcaster_user_login,
    broadcastUserId: fields.broadcaster_user_id,
    lowTrustStatus:
      fields.low_trust_status === "none"
        ? "no_treatment"
        : fields.low_trust_status,
  };
  return {
    eventType: type,
    userId: fields.user_id,
    fields: {
      ...fields,
      ...aliases,
      ...("moderator_user_id" in fields
        ? {
            "moderator.id": fields.moderator_user_id,
            "moderator.login": fields.moderator_user_login,
            "moderator.userName": fields.moderator_user_name,
          }
        : {}),
    },
  };
}
