import * as Schema from "effect/Schema";
import { KickUserIdSchema } from "./kick-ban";
import { TwitchEmoteChangeSchema } from "../twitch/twitch-emote-events";
export const kickEmoteEventNames = [
  "stream3.kick.7tv.emote.added",
  "stream3.kick.7tv.emote.removed",
] as const;
export type KickEmoteEvent = (typeof kickEmoteEventNames)[number];
export function isKickEmoteEvent(value: string): value is KickEmoteEvent {
  return kickEmoteEventNames.some((event) => event === value);
}
const text = (maximum: number) =>
  Schema.String.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(maximum),
    Schema.makeFilter((value) => !/[\uD800-\uDFFF\p{Cc}\p{Cf}]/u.test(value)),
  );
const name = text(200).check(
  Schema.makeFilter((value) => value === value.trim()),
);
const profile = Schema.String.check(
  Schema.isMaxLength(2000),
  Schema.makeFilter((value) => {
    if (!value) return true;
    if (/[\s\p{Cc}\p{Cf}\uD800-\uDFFF]/u.test(value)) return false;
    try {
      const parsed = new URL(value);
      return (
        parsed.protocol === "https:" && !parsed.username && !parsed.password
      );
    } catch {
      return false;
    }
  }),
);
/** Captured public Kick facts only; account display labels do not authorize these aliases. */
export const KickEmoteBroadcasterSchema = Schema.Struct({
  broadcastUserId: KickUserIdSchema,
  broadcastUser: Schema.optional(name),
  broadcastUsername: Schema.optional(name),
  broadcastUserProfileImage: Schema.optional(profile),
}).check(
  Schema.makeFilter((value) => value.broadcastUser === value.broadcastUsername),
);
export type KickEmoteBroadcaster = typeof KickEmoteBroadcasterSchema.Type;
/** Reuse the existing selected CDN policy; this family accepts only 7TV images. */
export const KickEmoteChangeSchema = Schema.Struct({
  ...TwitchEmoteChangeSchema.fields,
  emote_provider: Schema.Literal("7tv"),
  emote_id: text(100).check(Schema.isPattern(/^[A-Za-z0-9_-]+$/)),
  emote: text(100).check(Schema.makeFilter((value) => !/\s/u.test(value))),
}).check(
  Schema.makeFilter((value) => Schema.is(TwitchEmoteChangeSchema)(value)),
);
export const KickEmoteFieldsSchema = Schema.Struct({
  ...KickEmoteChangeSchema.fields,
  ...KickEmoteBroadcasterSchema.fields,
  account_id: KickUserIdSchema,
  broadcaster_user_id: KickUserIdSchema,
  observed_at: text(100).check(
    Schema.makeFilter((value) => {
      const timestamp = Date.parse(value);
      return (
        Number.isFinite(timestamp) &&
        new Date(timestamp).toISOString() === value
      );
    }),
  ),
  broadcaster_status: Schema.Literals(["available", "partial", "unavailable"]),
}).check(
  Schema.makeFilter((value) => {
    const suppliedName = value.broadcastUser !== undefined;
    const suppliedImage = !!value.broadcastUserProfileImage;
    return (
      Schema.is(KickEmoteChangeSchema)(value) &&
      Schema.is(KickEmoteBroadcasterSchema)(value) &&
      value.account_id === value.broadcaster_user_id &&
      value.account_id === value.broadcastUserId &&
      value.broadcaster_status ===
        (suppliedName && suppliedImage
          ? "available"
          : suppliedName || suppliedImage
            ? "partial"
            : "unavailable")
    );
  }),
);
export type KickEmoteFields = typeof KickEmoteFieldsSchema.Type;
export function kickEmoteExample(_event: KickEmoteEvent): KickEmoteFields {
  return {
    emote_provider: "7tv",
    emote_id: "62eb2d7cf9181963f72015da",
    emote: "ditto",
    imageUrl: "https://cdn.7tv.app/emote/62eb2d7cf9181963f72015da/4x.webp",
    account_id: "123",
    broadcaster_user_id: "123",
    broadcastUserId: "123",
    observed_at: "2026-10-25T10:00:00.000Z",
    broadcaster_status: "unavailable",
  };
}
export const kickEmoteLabels: Record<KickEmoteEvent, string> = {
  "stream3.kick.7tv.emote.added": "Kick · 7TV Emote Added",
  "stream3.kick.7tv.emote.removed": "Kick · 7TV Emote Removed",
};
