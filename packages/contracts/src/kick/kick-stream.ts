import * as Schema from "effect/Schema";
const text = (maximum: number) =>
  Schema.String.check(Schema.isMaxLength(maximum));
const timestamp = text(100).check(Schema.isMinLength(1));
const broadcaster = Schema.Struct({
  user_id: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
  ),
  username: text(200).check(Schema.isMinLength(1)),
  profile_picture: Schema.optional(text(2000)),
  is_anonymous: Schema.optional(Schema.Literal(false)),
});
/** Documented Kick v1 status variants; timestamp calendar/order checks belong to the adapter. */
export const KickStreamStatusWireSchema = Schema.Union([
  Schema.Struct({
    broadcaster,
    is_live: Schema.Literal(true),
    title: text(2000),
    started_at: timestamp,
    ended_at: Schema.Null,
  }),
  Schema.Struct({
    broadcaster,
    is_live: Schema.Literal(false),
    title: text(2000),
    started_at: timestamp,
    ended_at: timestamp,
  }),
]);
export type KickStreamStatusWire = typeof KickStreamStatusWireSchema.Type;
export const kickStreamOnlineExample = {
  account_id: "123",
  broadcaster_user_id: "123",
  broadcaster_username: "Creator",
  broadcastUser: "Creator",
  broadcastUserId: "123",
  broadcastUsername: "Creator",
  broadcastUserProfileImage: "https://example.com/broadcaster_avatar.jpg",
  is_live: true,
  title: "Stream Title",
  started_at: "2026-10-25T10:00:00.123456789-04:00",
  startedAt: "2026-10-25T10:00:00.123456789-04:00",
  ended_at: null,
  category_status: "unavailable",
} as const;
export const kickStreamOfflineExample = {
  account_id: "123",
  broadcaster_user_id: "123",
  broadcaster_username: "Creator",
  broadcastUser: "Creator",
  broadcastUserId: "123",
  broadcastUsername: "Creator",
  broadcastUserProfileImage: "https://example.com/broadcaster_avatar.jpg",
  is_live: false,
  title: "Stream Title",
  started_at: "2026-10-25T10:00:00.123456789-04:00",
  startedAt: "2026-10-25T10:00:00.123456789-04:00",
  ended_at: "2026-10-25T12:00:00.123456789-04:00",
  endedAt: "2026-10-25T12:00:00.123456789-04:00",
} as const;
