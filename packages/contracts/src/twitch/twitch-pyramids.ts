import * as Schema from "effect/Schema";
import { isAutomationValue } from "../automation/automation-value";
import { isProviderTimestamp } from "../integrations/provider-time";
import { TwitchConnectionProfileSchema } from "./twitch-connection-events";

const text = (maximum: number) =>
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(maximum));
const id = text(512);
const safe = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
const positive = safe.check(Schema.isGreaterThanOrEqualTo(1));
export const twitchPyramidAccountLimit = 32;
export const twitchPyramidUserLimit = 10000;
export const twitchPyramidAttemptLifetimeMs = 60000;
export const TwitchPyramidRowSchema = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("row"),
    provider: Schema.Literals(["twitch", "bttv", "ffz", "7tv"]),
    emoteId: id,
    emoteName: text(200),
    width: safe.check(Schema.isBetween({ minimum: 1, maximum: 100 })),
  }),
  Schema.Struct({ kind: Schema.Literal("break") }),
  Schema.Struct({ kind: Schema.Literal("unknown") }),
]);
export type TwitchPyramidRow = typeof TwitchPyramidRowSchema.Type;
const settings = {
  enabled: Schema.Boolean,
  minimumWidth: safe.check(Schema.isBetween({ minimum: 2, maximum: 100 })),
  sharedChatParticipation: Schema.Boolean,
};
const state = { accountId: id, settingsRevision: positive, ...settings };
export const TwitchPyramidStateSchema = Schema.Struct(state);
export type TwitchPyramidState = typeof TwitchPyramidStateSchema.Type;
export const TwitchPyramidConfigureSchema = Schema.Struct({
  accountId: id,
  expectedSettingsRevision: Schema.NullOr(positive),
  ...settings,
});
export type TwitchPyramidConfigure = typeof TwitchPyramidConfigureSchema.Type;
const limits = { limit: Schema.Literal(32), userLimit: Schema.Literal(10000) };
export const TwitchPyramidStatusSchema = Schema.Union([
  Schema.Struct({ status: Schema.Literal("disconnected") }),
  Schema.Struct({
    status: Schema.Literal("unconfigured"),
    accountId: id,
    ...limits,
  }),
  Schema.Struct({
    status: Schema.Literal("configured"),
    ...state,
    ...limits,
    recognition: Schema.optional(
      Schema.Literals([
        "inactive",
        "starting",
        "observing",
        "metadata-gap",
        "storage-unavailable",
        "capacity",
      ]),
    ),
    recognitionError: Schema.optional(text(500)),
  }),
]);
export type TwitchPyramidStatus = typeof TwitchPyramidStatusSchema.Type;
export const twitchPyramidEvents = {
  broken: "stream3.twitch.pyramid.broken",
  success: "stream3.twitch.pyramid.success",
} as const;
export type TwitchPyramidEvent =
  (typeof twitchPyramidEvents)[keyof typeof twitchPyramidEvents];
export function isTwitchPyramidEvent(
  event: string,
): event is TwitchPyramidEvent {
  return (
    event === twitchPyramidEvents.broken ||
    event === twitchPyramidEvents.success
  );
}
const common = {
  account_id: id,
  channel_id: id,
  broadcaster_user_id: id,
  message_id: id,
  observed_at: text(100).check(Schema.makeFilter(isProviderTimestamp)),
  userId: id,
  user: text(200),
  userName: text(100),
  pyramidWidth: safe.check(Schema.isBetween({ minimum: 2, maximum: 100 })),
  pyramidEmote: text(200),
  emote_provider: Schema.Literals(["twitch", "bttv", "ffz", "7tv"]),
  emote_id: id,
};
const valid = (value: {
  account_id: string;
  channel_id: string;
  broadcaster_user_id: string;
  broadcastUserId: string;
}) =>
  value.account_id === value.channel_id &&
  value.account_id === value.broadcaster_user_id &&
  value.broadcastUserId === value.account_id &&
  isAutomationValue({ event: value });
export const TwitchPyramidBrokenFieldsSchema =
  TwitchConnectionProfileSchema.mapMembers((members) => [
    Schema.Struct({
      ...common,
      ...members[0].fields,
      totalPyramidsBroken: positive,
      pyramidOwnerId: id,
      pyramidOwnerUsername: text(100),
      pyramidOwnerDisplayName: text(200),
    }),
    Schema.Struct({
      ...common,
      ...members[1].fields,
      totalPyramidsBroken: positive,
      pyramidOwnerId: id,
      pyramidOwnerUsername: text(100),
      pyramidOwnerDisplayName: text(200),
    }),
  ]).check(Schema.makeFilter(valid));
export const TwitchPyramidSuccessFieldsSchema =
  TwitchConnectionProfileSchema.mapMembers((members) => [
    Schema.Struct({ ...common, ...members[0].fields, totalPyramids: positive }),
    Schema.Struct({ ...common, ...members[1].fields, totalPyramids: positive }),
  ]).check(Schema.makeFilter(valid));
export type TwitchPyramidBrokenFields =
  typeof TwitchPyramidBrokenFieldsSchema.Type;
export type TwitchPyramidSuccessFields =
  typeof TwitchPyramidSuccessFieldsSchema.Type;
export function twitchPyramidFieldsSchema(event: TwitchPyramidEvent) {
  return event === twitchPyramidEvents.broken
    ? TwitchPyramidBrokenFieldsSchema
    : TwitchPyramidSuccessFieldsSchema;
}
export function twitchPyramidExample(
  event: typeof twitchPyramidEvents.broken,
): TwitchPyramidBrokenFields;
export function twitchPyramidExample(
  event: typeof twitchPyramidEvents.success,
): TwitchPyramidSuccessFields;
export function twitchPyramidExample(
  event: TwitchPyramidEvent,
): TwitchPyramidBrokenFields | TwitchPyramidSuccessFields;
export function twitchPyramidExample(
  event: TwitchPyramidEvent,
): TwitchPyramidBrokenFields | TwitchPyramidSuccessFields {
  const base = {
    account_id: "12345",
    channel_id: "12345",
    broadcaster_user_id: "12345",
    message_id: "pyramid-message",
    observed_at: "2026-10-25T12:00:00.000Z",
    userId: "23456",
    user: "Alex",
    userName: "alex",
    pyramidWidth: 3,
    pyramidEmote: "Kappa",
    emote_provider: "twitch" as const,
    emote_id: "25",
    profile_status: "unavailable" as const,
    broadcastUserId: "12345",
  };
  return event === twitchPyramidEvents.broken
    ? {
        ...base,
        totalPyramidsBroken: 1,
        pyramidOwnerId: "34567",
        pyramidOwnerUsername: "starter",
        pyramidOwnerDisplayName: "Starter",
      }
    : { ...base, totalPyramids: 1 };
}
