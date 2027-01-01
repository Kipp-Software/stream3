import * as Schema from "effect/Schema";

const text = (maximum: number) =>
  Schema.String.check(Schema.isMaxLength(maximum));
const identity = {
  user_id: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
  ),
  username: text(200).check(Schema.isMinLength(1)),
  is_anonymous: Schema.optional(Schema.Literal(false)),
};
/** Selected public identities from the documented Kick v1 channel.followed body. */
export const KickFollowWireSchema = Schema.Struct({
  broadcaster: Schema.Struct({
    ...identity,
    profile_picture: Schema.optional(text(2000)),
  }),
  follower: Schema.Struct({
    ...identity,
    channel_slug: Schema.optional(text(50).check(Schema.isMinLength(1))),
  }),
});
export type KickFollowWire = typeof KickFollowWireSchema.Type;
export const kickFollowExample = {
  account_id: "123",
  broadcaster_user_id: "123",
  broadcaster_username: "Creator",
  broadcastUser: "Creator",
  broadcastUsername: "Creator",
  broadcastUserId: "123",
  broadcastUserProfileImage: "https://example.com/broadcaster_avatar.jpg",
  user: "Follower",
  userName: "follower",
  userId: "456",
  userType: "kick",
  follower_login_status: "available",
  follow_first_in_run: true,
} as const;
