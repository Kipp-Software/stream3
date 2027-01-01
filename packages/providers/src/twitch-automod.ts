import * as Schema from "effect/Schema";
import { isProviderTimestamp } from "./provider-time.ts";

const text = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const id = text(100).check(Schema.isMinLength(1));
const number = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
const list = <S extends Schema.Top>(item: S) =>
  Schema.Array(item).check(Schema.isMaxLength(100));
const optional = <S extends Schema.Top>(item: S) =>
  Schema.optional(Schema.NullOr(item));
const boundary = Schema.Struct({ start_pos: number, end_pos: number }).check(
  Schema.makeFilter((value) => value.end_pos >= value.start_pos),
);
const broadcaster = {
  broadcaster_user_id: id,
  broadcaster_user_login: text(100),
  broadcaster_user_name: text(200),
};
const sender = { user_id: id, user_login: text(100), user_name: text(200) };
const moderator = {
  moderator_user_id: text(100),
  moderator_user_login: text(100),
  moderator_user_name: text(200),
};
const fragment = Schema.Struct({
  type: Schema.Literals(["text", "emote", "cheermote"]),
  text: text(2000),
  emote: optional(Schema.Struct({ id, emote_set_id: id })),
  cheermote: optional(
    Schema.Struct({ prefix: text(200), bits: number, tier: number }),
  ),
});
const message = {
  ...broadcaster,
  ...sender,
  message_id: text(512).check(Schema.isMinLength(1)),
  held_at: text(64).check(Schema.makeFilter(isProviderTimestamp)),
  reason: Schema.Literals(["automod", "blocked_term", "blocked_link"]),
  message: Schema.Struct({ text: text(2000), fragments: list(fragment) }),
  automod: optional(
    Schema.Struct({
      category: text(200),
      level: Schema.Number.check(
        Schema.isInt(),
        Schema.isBetween({ minimum: 1, maximum: 4 }),
      ),
      boundaries: list(boundary),
    }),
  ),
  blocked_term: optional(
    Schema.Struct({
      terms_found: list(
        Schema.Struct({
          term_id: id,
          boundary,
          owner_broadcaster_user_id: id,
          owner_broadcaster_user_login: text(100),
          owner_broadcaster_user_name: text(200),
        }),
      ),
    }),
  ),
};
const held = Schema.Struct(message);
const updated = Schema.Struct({
  ...message,
  ...moderator,
  status: Schema.Literals([
    "approved",
    "denied",
    "expired",
    "Approved",
    "Denied",
    "Expired",
  ]),
});
const terms = Schema.Struct({
  ...broadcaster,
  ...moderator,
  action: Schema.Literals([
    "add_blocked",
    "remove_blocked",
    "add_permitted",
    "remove_permitted",
  ]),
  from_automod: Schema.Boolean,
  terms: list(text(2000)),
});
export type TwitchAutomodType =
  | "automod.message.hold"
  | "automod.message.update"
  | "automod.terms.update";
/** Moderation-only projection: no raw payload or unreviewed chat display. */
export function projectTwitchAutomod(
  type: TwitchAutomodType,
  payload: unknown,
) {
  if (type === "automod.terms.update") {
    const fields = Schema.decodeUnknownSync(terms)(payload);
    return {
      eventType: `automod.terms.update.${fields.action}` as const,
      fields: { ...fields, provider_type: type },
      userId: fields.moderator_user_id,
    };
  }
  if (type === "automod.message.update") {
    const fields = Schema.decodeUnknownSync(updated)(payload);
    return {
      eventType: type,
      fields: { ...fields, status: fields.status.toLowerCase() },
      userId: fields.user_id,
    };
  }
  const fields = Schema.decodeUnknownSync(held)(payload);
  return { eventType: type, fields, userId: fields.user_id };
}
