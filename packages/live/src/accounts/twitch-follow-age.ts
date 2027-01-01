import {
  normalizeTwitchUserLogin,
  TwitchFollowAgeResultSchema,
  type TwitchFollowAgeOperation,
  type AccountConnection,
  type AutomationPlatformResult,
} from "@stream3/contracts";
import {
  isProviderTimestamp,
  providerInstantNanoseconds,
} from "@stream3/providers/provider-time";
import * as Schema from "effect/Schema";
import { RequestError } from "@stream3/workflows/errors";
import { decodeTwitchLoginTarget } from "./twitch-moderation-target.ts";
const text = (max: number) =>
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(max));
const follower = Schema.Struct({
  user_id: text(100),
  user_login: text(100),
  user_name: text(200),
  followed_at: text(100).check(Schema.makeFilter(isProviderTimestamp)),
});
export class TwitchFollowAgeError extends RequestError {
  readonly outcome = "failure" as const;
  constructor(_outcome: "failure" | "unknown", message: string) {
    super(message);
  }
}
export function followAgeFailure(error: unknown): never {
  if (error instanceof TwitchFollowAgeError) throw error;
  throw new TwitchFollowAgeError(
    "failure",
    "Could not read Twitch follow age. Check the target, follower permission and provider response before trying again.",
  );
}
const second = 1000000000n;
const minute = 60n * second;
const hour = 60n * minute;
const day = 24n * hour;
function clampedDate(source: Date, year: number, month: number): Date {
  const last = new Date(source);
  last.setUTCFullYear(year, month + 1, 0);
  const result = new Date(source);
  result.setUTCFullYear(
    year,
    month,
    Math.min(source.getUTCDate(), last.getUTCDate()),
  );
  return result;
}
const grouped = (value: bigint) =>
  value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const weekdays = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
const months = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
export function projectTwitchFollowAge(
  payload: unknown,
  targetId: string,
  nowMs: number,
): AutomationPlatformResult {
  const { total, data } = Schema.decodeUnknownSync(
    Schema.Struct({
      total: Schema.Number.check(
        Schema.isInt(),
        Schema.isGreaterThanOrEqualTo(0),
        Schema.isLessThanOrEqualTo(Number.MAX_SAFE_INTEGER),
      ),
      data: Schema.Array(follower).check(Schema.isMaxLength(1)),
    }),
  )(payload);
  const row = data[0];
  if (!row) return { isFollowing: false };
  if (total === 0 || row.user_id !== targetId)
    throw new TwitchFollowAgeError(
      "failure",
      "Twitch returned inconsistent or mismatched follower details.",
    );
  const now = new Date(nowMs);
  if (!Number.isSafeInteger(nowMs) || !Number.isFinite(now.getTime()))
    throw new TwitchFollowAgeError(
      "failure",
      "The current clock cannot be used to calculate follow age.",
    );
  const instant = providerInstantNanoseconds(row.followed_at);
  const current = BigInt(nowMs) * 1000000n;
  if (instant > current)
    throw new TwitchFollowAgeError(
      "failure",
      "The follow timestamp is later than the current clock.",
    );
  // Keep the source's full fraction while Date supplies only UTC calendar fields.
  const origin = new Date(row.followed_at.replace(/\.\d{1,9}/, ""));
  const fraction = instant - BigInt(origin.getTime()) * 1000000n;
  const at = (date: Date) => BigInt(date.getTime()) * 1000000n + fraction;
  let years = now.getUTCFullYear() - origin.getUTCFullYear();
  let yearAnchor = clampedDate(
    origin,
    origin.getUTCFullYear() + years,
    origin.getUTCMonth(),
  );
  if (at(yearAnchor) > current) {
    years--;
    yearAnchor = clampedDate(
      origin,
      origin.getUTCFullYear() + years,
      origin.getUTCMonth(),
    );
  }
  let monthCount = Math.min(
    11,
    (now.getUTCFullYear() - yearAnchor.getUTCFullYear()) * 12 +
      now.getUTCMonth() -
      yearAnchor.getUTCMonth(),
  );
  let monthAnchor = clampedDate(
    yearAnchor,
    yearAnchor.getUTCFullYear(),
    yearAnchor.getUTCMonth() + monthCount,
  );
  if (at(monthAnchor) > current) {
    monthCount--;
    monthAnchor = clampedDate(
      yearAnchor,
      yearAnchor.getUTCFullYear(),
      yearAnchor.getUTCMonth() + monthCount,
    );
  }
  let remaining = current - at(monthAnchor);
  const days = Number(remaining / day);
  remaining %= day;
  const hours = Number(remaining / hour);
  remaining %= hour;
  const minutes = Number(remaining / minute);
  remaining %= minute;
  const seconds = Number(remaining / second);
  const units = [
    [years, "year", "y"],
    [monthCount, "month", "m"],
    [days, "day", "d"],
    [hours, "hour", "h"],
    [minutes, "minute", "m"],
    [seconds, "second", "s"],
  ] as const;
  const elapsed = current - instant;
  return Schema.decodeUnknownSync(TwitchFollowAgeResultSchema)({
    isFollowing: true,
    "followAge.years": years,
    "followAge.months": monthCount,
    "followAge.days": days,
    "followAge.hours": hours,
    "followAge.minutes": minutes,
    "followAge.seconds": seconds,
    followAgeDays: grouped(elapsed / day),
    followAgeMinutes: grouped(elapsed / minute),
    followAgeSeconds: grouped(elapsed / second),
    followAgeLong: units
      .map(([value, name]) => `${value} ${name}${value === 1 ? "" : "s"}`)
      .join(", "),
    followAgeShort: units
      .map(([value, , suffix]) => `${value}${suffix}`)
      .join(", "),
    followDate: `${weekdays[origin.getUTCDay()]}, ${origin.getUTCDate()} ${months[origin.getUTCMonth()]} ${origin.getUTCFullYear()}`,
    followUser: row.user_name,
    followUserName: row.user_login,
    followUserId: row.user_id,
  });
}
export async function executeTwitchFollowAge(
  account: AccountConnection,
  operation: TwitchFollowAgeOperation,
  request: (url: string, init?: RequestInit) => Promise<unknown>,
  check: () => void,
  now: () => number = Date.now,
): Promise<AutomationPlatformResult> {
  if (!account.accountId)
    throw new TwitchFollowAgeError(
      "failure",
      "The connected Twitch account identity is unavailable.",
    );
  if (!account.scopes.includes("moderator:read:followers"))
    throw new TwitchFollowAgeError(
      "failure",
      "Reconnect Twitch in Connections to grant follower read access.",
    );
  const broadcasterId = account.accountId;
  check();
  let targetId = operation.userId;
  if (operation.userLogin !== undefined) {
    const login = normalizeTwitchUserLogin(operation.userLogin);
    if (!login)
      throw new TwitchFollowAgeError("failure", "Enter a valid Twitch login.");
    targetId = decodeTwitchLoginTarget(
      await request(
        `https://api.twitch.tv/helix/users?${new URLSearchParams({ login })}`,
      ),
      login,
    ).id;
    check();
  }
  if (!targetId || !/^[1-9][0-9]{0,99}$/.test(targetId))
    throw new TwitchFollowAgeError("failure", "Enter a valid Twitch user ID.");
  const payload = await request(
    `https://api.twitch.tv/helix/channels/followers?${new URLSearchParams({ broadcaster_id: broadcasterId, user_id: targetId, first: "1" })}`,
  );
  check();
  return projectTwitchFollowAge(payload, targetId, now());
}
