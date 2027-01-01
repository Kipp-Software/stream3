import * as Schema from "effect/Schema";
import { normalizeKickLogin } from "@stream3/contracts";

export const kickBroadcasterProfileFields = {
  profile_picture: Schema.optional(
    Schema.String.check(Schema.isMaxLength(2000)),
  ),
};
export const kickAudienceLoginFields = {
  channel_slug: Schema.optional(
    Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(50)),
  ),
};
/** Public webhook facts only; no profile fetch or display-name-to-login inference. */
export function kickBroadcasterAliases(person: {
  user_id: number;
  username: string;
  profile_picture?: string;
}) {
  const id = String(person.user_id);
  return {
    account_id: id,
    broadcaster_user_id: id,
    broadcaster_username: person.username,
    broadcastUser: person.username,
    broadcastUsername: person.username,
    broadcastUserId: id,
    ...(person.profile_picture === undefined
      ? {}
      : { broadcastUserProfileImage: person.profile_picture }),
  };
}
export function kickAudienceUserAliases(
  person: { user_id: number; username: string; channel_slug?: string } | null,
): {
  user_login_status: "available" | "unavailable";
  user?: string;
  userId?: string;
  userType?: "kick";
  userName?: string;
} {
  if (!person) return { user_login_status: "unavailable" as const };
  const login =
    person.channel_slug === undefined
      ? undefined
      : normalizeKickLogin(person.channel_slug);
  if (person.channel_slug !== undefined && !login)
    throw Error("Invalid Kick audience login");
  return {
    user: person.username,
    userId: String(person.user_id),
    userType: "kick" as const,
    ...(login === undefined ? {} : { userName: login }),
    user_login_status:
      login === undefined ? ("unavailable" as const) : ("available" as const),
  };
}
