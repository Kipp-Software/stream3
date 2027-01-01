import * as Schema from "effect/Schema";
import { KickFollowWireSchema, normalizeKickLogin } from "@stream3/contracts";

export class KickFollowPayloadError extends Error {
  constructor() {
    super("Kick follow has invalid or unsupported public identities.");
    this.name = "KickFollowPayloadError";
  }
}
/** Project available public aliases without guessing login, roles or activity history. */
export function projectKickFollow(payload: unknown) {
  try {
    const value = Schema.decodeUnknownSync(KickFollowWireSchema)(payload);
    const login =
      value.follower.channel_slug === undefined
        ? undefined
        : normalizeKickLogin(value.follower.channel_slug);
    if (value.follower.channel_slug !== undefined && !login)
      throw new KickFollowPayloadError();
    const accountId = String(value.broadcaster.user_id);
    const userId = String(value.follower.user_id);
    return {
      type: "follow" as const,
      actor: { provider: "kick" as const, userId },
      name: value.follower.username,
      quantity: 1,
      unit: "followers",
      fields: {
        account_id: accountId,
        broadcaster_user_id: accountId,
        broadcaster_username: value.broadcaster.username,
        broadcastUser: value.broadcaster.username,
        broadcastUsername: value.broadcaster.username,
        broadcastUserId: accountId,
        ...(value.broadcaster.profile_picture === undefined
          ? {}
          : { broadcastUserProfileImage: value.broadcaster.profile_picture }),
        user: value.follower.username,
        userId,
        userType: "kick" as const,
        ...(login ? { userName: login } : {}),
        follower_login_status: login
          ? ("available" as const)
          : ("unavailable" as const),
      },
    };
  } catch {
    throw new KickFollowPayloadError();
  }
}
