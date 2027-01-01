import * as Schema from "effect/Schema";
import { YoutubeModerationIdentitySchema } from "../youtube/youtube-moderation";
import { normalizeTwitchUserLogin } from "../twitch/twitch-login";
import { KickUserIdSchema, normalizeKickLogin } from "../kick/kick-ban";
export function normalizeProviderLogin(
  provider: "twitch" | "kick",
  value: string,
): string | undefined {
  return provider === "kick"
    ? normalizeKickLogin(value)
    : normalizeTwitchUserLogin(value);
}
export function validProviderUserId(provider: "twitch" | "kick", id: string) {
  return provider === "kick"
    ? Schema.is(KickUserIdSchema)(id)
    : /^[1-9]\d{0,99}$/.test(id);
}

export function providerUserTarget(
  provider: "twitch" | "kick",
  { userId, userLogin }: { userId?: string; userLogin?: string },
) {
  if (userId !== undefined)
    return userLogin === undefined && validProviderUserId(provider, userId)
      ? ({ type: "id", id: userId } as const)
      : undefined;
  const login =
    userLogin === undefined
      ? undefined
      : normalizeProviderLogin(provider, userLogin);
  return login ? ({ type: "login", login } as const) : undefined;
}

/** Community grants are validated before and after account settings are resolved. */
export function validProviderAccountId(
  provider: "twitch" | "kick" | "youtube",
  value: string,
) {
  if (value.startsWith("$")) return /^\$[a-z][a-z0-9_.-]{0,79}$/u.test(value);
  return provider === "youtube"
    ? value.trim() === value &&
        !value.includes("{{") &&
        Schema.is(YoutubeModerationIdentitySchema)(value)
    : validProviderUserId(provider, value);
}
