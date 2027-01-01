import * as Schema from "effect/Schema";
import { isAutomationValue } from "../automation/automation-value";
import { isProviderTimestamp } from "../integrations/provider-time";
import { YoutubeModerationIdentitySchema } from "./youtube-moderation";

export const youtubeUserBannedEvent = "stream3.youtube.user_banned";
export const youtubeUserTimedOutEvent = "stream3.youtube.user_timed_out";
export const youtubeModerationEvents = [
  youtubeUserBannedEvent,
  youtubeUserTimedOutEvent,
] as const;
export type YoutubeModerationEvent = (typeof youtubeModerationEvents)[number];
export function isYoutubeModerationEvent(
  event: string,
): event is YoutubeModerationEvent {
  return youtubeModerationEvents.some((candidate) => candidate === event);
}
export const YoutubeBanDurationExactSchema = Schema.String.check(
  Schema.isMaxLength(20),
  Schema.isPattern(/^(?:0|[1-9][0-9]*)$/),
  Schema.makeFilter(
    (value) =>
      value.length <= 20 &&
      /^(?:0|[1-9][0-9]*)$/.test(value) &&
      BigInt(value) <= 18446744073709551615n,
  ),
);
const safe = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
export type YoutubeTimeoutFilter = {
  min?: number | string;
  max?: number | string;
};
export const YoutubeTimeoutBoundSchema = Schema.Union([
  safe,
  YoutubeBanDurationExactSchema,
]);
export const YoutubeTimeoutFilterSchema = Schema.Struct({
  min: Schema.optional(YoutubeTimeoutBoundSchema),
  max: Schema.optional(YoutubeTimeoutBoundSchema),
}).check(
  Schema.makeFilter(
    (value) =>
      value.min === undefined ||
      value.max === undefined ||
      BigInt(value.min) <= BigInt(value.max),
  ),
);
const YoutubeTimeoutDraftFilterSchema = Schema.Struct({
  min: Schema.optional(
    Schema.Union([Schema.Number, Schema.String.check(Schema.isMaxLength(100))]),
  ),
  max: Schema.optional(
    Schema.Union([Schema.Number, Schema.String.check(Schema.isMaxLength(100))]),
  ),
});
export function youtubeTimeoutFilterSchema(draft: boolean) {
  return draft ? YoutubeTimeoutDraftFilterSchema : YoutubeTimeoutFilterSchema;
}
function bound(
  value: number | string | undefined,
): number | string | undefined | false {
  if (value === undefined || (typeof value === "string" && value.trim() === ""))
    return;
  if (typeof value === "number")
    return Number.isSafeInteger(value) && value >= 0 ? value : false;
  const selected = value.trim();
  if (!/^\d+$/.test(selected) || selected.length > 100) return false;
  const exact = BigInt(selected);
  if (exact > 18446744073709551615n) return false;
  return exact <= BigInt(Number.MAX_SAFE_INTEGER)
    ? Number(exact)
    : exact.toString();
}
export function youtubeTimeoutFilterError(
  filter: YoutubeTimeoutFilter | undefined,
  _resolved = false,
): string | undefined {
  if (!filter) return;
  const min = bound(filter.min),
    max = bound(filter.max);
  if (min === false || max === false)
    return "Use whole seconds from 0 to 18446744073709551615.";
  if (min !== undefined && max !== undefined && BigInt(min) > BigInt(max))
    return "Minimum duration must not exceed maximum duration.";
}
export function normalizeYoutubeTimeoutFilter(
  filter: YoutubeTimeoutFilter | undefined,
): typeof YoutubeTimeoutFilterSchema.Type {
  const error = youtubeTimeoutFilterError(filter);
  if (error) throw Error(error);
  const min = bound(filter?.min),
    max = bound(filter?.max);
  if (min === false || max === false)
    throw Error("Invalid timeout duration criterion.");
  return {
    ...(min === undefined ? {} : { min }),
    ...(max === undefined ? {} : { max }),
  };
}
/** Source Max-only means exact, not an upper bound. Compare exact known seconds without rounding. */
export function matchesYoutubeTimeoutDuration(
  filter: YoutubeTimeoutFilter | undefined,
  fields: { banDuration?: number; ban_duration_exact?: string },
): boolean {
  if (youtubeTimeoutFilterError(filter)) return false;
  const { min, max } = normalizeYoutubeTimeoutFilter(filter);
  if (min === undefined && max === undefined) return true;
  const selected = fields.ban_duration_exact ?? fields.banDuration;
  if (
    selected === undefined ||
    !Schema.is(YoutubeBanDurationExactSchema)(String(selected)) ||
    (typeof selected === "number" && !Number.isSafeInteger(selected))
  )
    return false;
  const duration = BigInt(selected);
  if (min === undefined) return duration === BigInt(max!);
  return (
    duration >= BigInt(min) && (max === undefined || duration <= BigInt(max))
  );
}
const id = YoutubeModerationIdentitySchema;
const text = Schema.String.check(Schema.isMaxLength(200));
const publicUrl = (protocols: readonly string[]) =>
  Schema.String.check(
    Schema.isMaxLength(2000),
    Schema.makeFilter((value) => {
      if (
        new TextEncoder().encode(value).byteLength > 2000 ||
        /[\p{Cc}\p{Cf}]/u.test(value)
      )
        return false;
      try {
        const parsed = new URL(value);
        return (
          protocols.includes(parsed.protocol) &&
          !parsed.username &&
          !parsed.password
        );
      } catch {
        return false;
      }
    }),
  );
const image = publicUrl(["https:"]);
export const YoutubeModerationChannelUrlSchema = publicUrl(["http:", "https:"]);
const common = {
  account_id: id,
  broadcaster_user_id: id,
  broadcastUserId: id,
  channel_id: id,
  messageId: id,
  eventId: id,
  publishedAt: Schema.String.check(
    Schema.isMaxLength(100),
    Schema.makeFilter(isProviderTimestamp),
  ),
  broadcastId: Schema.optional(id),
  "broadcast.id": Schema.optional(id),
  providerType: Schema.Literal("userBannedEvent"),
  "targetUser.id": id,
  "targetUser.name": Schema.optional(text),
  "targetUser.profileImageUrl": Schema.optional(image),
  "targetUser.url": Schema.optional(YoutubeModerationChannelUrlSchema),
  "moderator.id": Schema.optional(id),
  "moderator.name": Schema.optional(text),
  "moderator.profileImageUrl": Schema.optional(image),
  "moderator.url": Schema.optional(YoutubeModerationChannelUrlSchema),
  "moderator.isOwner": Schema.optional(Schema.Boolean),
  "moderator.isModerator": Schema.optional(Schema.Boolean),
  "moderator.isSponsor": Schema.optional(Schema.Boolean),
  "moderator.isVerified": Schema.optional(Schema.Boolean),
  ban_duration_exact: Schema.optional(YoutubeBanDurationExactSchema),
};
function consistent(value: {
  account_id: string;
  broadcaster_user_id: string;
  broadcastUserId: string;
  messageId: string;
  eventId: string;
  broadcastId?: string;
  "broadcast.id"?: string;
}) {
  return (
    value.account_id === value.broadcaster_user_id &&
    value.account_id === value.broadcastUserId &&
    value.messageId === value.eventId &&
    value.broadcastId === value["broadcast.id"] &&
    isAutomationValue(value)
  );
}
export const YoutubeUserBannedFieldsSchema = Schema.Struct({
  ...common,
  banType: Schema.Literal("permanent"),
  banDuration: Schema.Literal(0),
  duration_status: Schema.Literal("available"),
}).check(
  Schema.makeFilter(
    (value) =>
      consistent(value) &&
      (value.ban_duration_exact === undefined ||
        value.ban_duration_exact === "0"),
  ),
);
export const YoutubeUserTimedOutFieldsSchema = Schema.Struct({
  ...common,
  banType: Schema.Literal("temporary"),
  banDuration: Schema.optional(safe),
  duration: Schema.optional(safe),
  duration_status: Schema.Literals([
    "available",
    "unavailable",
    "outside-safe-range",
  ]),
}).check(
  Schema.makeFilter((value) => {
    if (!consistent(value) || value.duration !== value.banDuration)
      return false;
    if (value.ban_duration_exact === undefined)
      return (
        value.duration_status === "unavailable" &&
        value.banDuration === undefined
      );
    const exact = BigInt(value.ban_duration_exact);
    return exact <= BigInt(Number.MAX_SAFE_INTEGER)
      ? value.duration_status === "available" &&
          value.banDuration === Number(exact)
      : value.duration_status === "outside-safe-range" &&
          value.banDuration === undefined;
  }),
);
export const YoutubeModerationFieldsSchema = Schema.Union([
  YoutubeUserBannedFieldsSchema,
  YoutubeUserTimedOutFieldsSchema,
]);
export type YoutubeUserBannedFields = typeof YoutubeUserBannedFieldsSchema.Type;
export type YoutubeUserTimedOutFields =
  typeof YoutubeUserTimedOutFieldsSchema.Type;
export type YoutubeModerationFields = typeof YoutubeModerationFieldsSchema.Type;
export function youtubeModerationFieldsSchema(event: YoutubeModerationEvent) {
  switch (event) {
    case youtubeUserBannedEvent:
      return YoutubeUserBannedFieldsSchema;
    case youtubeUserTimedOutEvent:
      return YoutubeUserTimedOutFieldsSchema;
  }
}
export function youtubeModerationMinimalExample(
  event: YoutubeModerationEvent,
): YoutubeModerationFields {
  const common = {
    account_id: "channel-owner",
    broadcaster_user_id: "channel-owner",
    broadcastUserId: "channel-owner",
    channel_id: "live-chat-example",
    messageId: "moderation-example",
    eventId: "moderation-example",
    publishedAt: "2026-10-25T16:00:00Z",
    providerType: "userBannedEvent" as const,
    "targetUser.id": "target-example",
  };
  switch (event) {
    case youtubeUserBannedEvent:
      return {
        ...common,
        banType: "permanent",
        banDuration: 0,
        duration_status: "available",
      };
    case youtubeUserTimedOutEvent:
      return {
        ...common,
        banType: "temporary",
        duration_status: "unavailable",
      };
  }
}
export function youtubeModerationExample(
  event: YoutubeModerationEvent,
): YoutubeModerationFields {
  const common = {
    ...youtubeModerationMinimalExample(event),
    broadcastId: "broadcast-example",
    "broadcast.id": "broadcast-example",
    "targetUser.name": "Alex",
    "moderator.id": "moderator-example",
    "moderator.name": "Sam",
    "moderator.isModerator": false,
    "moderator.isOwner": true,
  };
  return event === youtubeUserTimedOutEvent
    ? {
        ...common,
        banType: "temporary",
        banDuration: 60,
        duration: 60,
        ban_duration_exact: "60",
        duration_status: "available",
      }
    : common;
}
