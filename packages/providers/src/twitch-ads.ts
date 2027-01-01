import { isProviderTimestamp } from "./provider-time.ts";
import * as Schema from "effect/Schema";
import { decodeProvider } from "./accounts.ts";

const text = Schema.String.check(Schema.isMaxLength(512));
const id = text.check(Schema.isMinLength(1));
const seconds = Schema.Number.check(
  Schema.isInt(),
  Schema.isGreaterThanOrEqualTo(0),
  Schema.isLessThanOrEqualTo(2147483647),
);
const timestamp = Schema.String.check(
  Schema.isMaxLength(64),
  Schema.makeFilter(isProviderTimestamp),
);
export const TwitchAdBreakSchema = Schema.Struct({
  duration_seconds: seconds,
  started_at: timestamp,
  is_automatic: Schema.Boolean,
  broadcaster_user_id: id,
  broadcaster_user_login: text,
  broadcaster_user_name: text,
  requester_user_id: id,
  requester_user_login: text,
  requester_user_name: text,
});
/** Pure public projection. The account EventSub owner validates identity and owns admission. */
export function projectTwitchAdBreak(payload: unknown) {
  const fields = decodeProvider(TwitchAdBreakSchema, payload);
  return {
    eventType: "channel.ad_break.begin" as const,
    fields,
    userId: fields.requester_user_id,
  };
}

const integerRepresentation = Schema.Union([
  seconds,
  Schema.String.check(
    Schema.isMaxLength(10),
    Schema.makeFilter(
      (value) => /^\d+$/.test(value) && Number(value) <= 2147483647,
    ),
  ),
]);
const timeRepresentation = Schema.Union([
  integerRepresentation,
  Schema.String.check(Schema.isMaxLength(64)),
]);
const optionalInteger = Schema.optional(integerRepresentation);
const scheduleSchema = Schema.Struct({
  snooze_count: integerRepresentation,
  snooze_refresh_at: timeRepresentation,
  next_ad_at: timeRepresentation,
  last_ad_at: Schema.optional(timeRepresentation),
  duration: optionalInteger,
  length_seconds: optionalInteger,
  preroll_free_time: optionalInteger,
  preroll_free_time_seconds: optionalInteger,
});
function time(value: string | number): string | null {
  if (
    value === "" ||
    value === 0 ||
    (typeof value === "string" && /^0+$/.test(value))
  )
    return null;
  if (typeof value === "number" || /^\d+$/.test(value)) {
    const seconds = Number(value);
    if (!Number.isSafeInteger(seconds) || seconds < 0 || seconds > 2147483647)
      throw new Error("Invalid ad timestamp");
    return new Date(seconds * 1000).toISOString();
  }
  if (!isProviderTimestamp(value)) throw new Error("Invalid ad timestamp");
  return new Date(value).toISOString();
}
function alias(
  a: string | number | undefined,
  b: string | number | undefined,
): number {
  if (
    (a === undefined && b === undefined) ||
    (a !== undefined && b !== undefined && Number(a) !== Number(b))
  )
    throw new Error("Missing or conflicting ad schedule values");
  return Number(a ?? b);
}
function row<T>(schema: Schema.ConstraintDecoder<T>, body: unknown): T {
  return decodeProvider(
    Schema.Struct({
      data: Schema.Array(schema).check(Schema.isBetweenLength(1, 1)),
    }),
    body,
  ).data[0];
}
export function decodeTwitchAdSchedule(body: unknown, sampledAt: number) {
  const value = row(scheduleSchema, body);
  const preroll = alias(
    value.preroll_free_time,
    value.preroll_free_time_seconds,
  );
  if (value.last_ad_at === undefined) throw new Error("Missing last ad time");
  return {
    sampled_at: new Date(sampledAt).toISOString(),
    preroll_free: preroll > 0,
    preroll_free_seconds: preroll,
    snooze_count: Number(value.snooze_count),
    snooze_refresh_at: time(value.snooze_refresh_at),
    next_ad_at: time(value.next_ad_at),
    last_ad_at: time(value.last_ad_at),
    duration_seconds: alias(value.duration, value.length_seconds),
  };
}
export function decodeTwitchAdSnooze(body: unknown, sampledAt: number) {
  const value = row(
    Schema.Struct({
      snooze_count: integerRepresentation,
      snooze_refresh_at: timeRepresentation,
      next_ad_at: timeRepresentation,
    }),
    body,
  );
  return {
    acknowledged: true,
    details_available: true,
    sampled_at: new Date(sampledAt).toISOString(),
    snooze_count: Number(value.snooze_count),
    snooze_refresh_at: time(value.snooze_refresh_at),
    next_ad_at: time(value.next_ad_at),
  };
}
export function decodeTwitchCommercial(body: unknown) {
  const value = row(
    Schema.Struct({ length: seconds, retry_after: seconds }),
    body,
  );
  return {
    acknowledged: true,
    details_available: true,
    duration_seconds: value.length,
    retry_after_seconds: value.retry_after,
  };
}

export function decodeTwitchLiveStream(body: unknown, accountId: string) {
  const value = decodeProvider(
    Schema.Struct({
      data: Schema.Array(
        Schema.Struct({
          id,
          user_id: id,
          type: Schema.Literal("live"),
          started_at: timestamp,
        }),
      ).check(Schema.isMaxLength(1)),
    }),
    body,
  ).data[0];
  if (value && value.user_id !== accountId)
    throw new Error("Twitch returned another channel's live state");
  return value ? { streamId: value.id, startedAt: value.started_at } : null;
}
