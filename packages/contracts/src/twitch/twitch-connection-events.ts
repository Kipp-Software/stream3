import * as Schema from "effect/Schema";
export const twitchConnectionEventNames = [
  "stream3.twitch.account.authenticated",
  "stream3.twitch.eventsub.connected",
  "stream3.twitch.eventsub.disconnected",
  "stream3.twitch.chat.connected",
  "stream3.twitch.chat.disconnected",
] as const;
export type TwitchConnectionEvent = (typeof twitchConnectionEventNames)[number];
export function isTwitchConnectionEvent(
  value: string,
): value is TwitchConnectionEvent {
  return twitchConnectionEventNames.some((name) => name === value);
}
const identity = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(100),
);
const text = (max: number) =>
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(max));
export const TwitchConnectionProfileResponseSchema = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      id: identity,
      login: text(100),
      display_name: text(200),
      broadcaster_type: Schema.Literals(["", "affiliate", "partner"]),
    }),
  ).check(Schema.isMinLength(1), Schema.isMaxLength(1)),
});
const available = {
  profile_status: Schema.Literal("available"),
  broadcastUserId: identity,
  broadcastUserName: text(100),
  broadcastUser: text(200),
  broadcastIsAffiliate: Schema.Boolean,
  broadcastIsPartner: Schema.Boolean,
};
const unavailable = {
  profile_status: Schema.Literal("unavailable"),
  broadcastUserId: identity,
  broadcastUserName: Schema.optional(Schema.Never),
  broadcastUser: Schema.optional(Schema.Never),
  broadcastIsAffiliate: Schema.optional(Schema.Never),
  broadcastIsPartner: Schema.optional(Schema.Never),
};
const exclusiveStatus = Schema.makeFilter(
  (fields: { broadcastIsAffiliate: boolean; broadcastIsPartner: boolean }) =>
    !(fields.broadcastIsAffiliate && fields.broadcastIsPartner) ||
    "Affiliate and partner classifications are exclusive.",
);
export const TwitchConnectionProfileSchema = Schema.Union([
  Schema.Struct(available).check(exclusiveStatus),
  Schema.Struct(unavailable),
]);
export type TwitchConnectionProfile = typeof TwitchConnectionProfileSchema.Type;
const base = {
  account_id: identity,
  broadcaster_user_id: identity,
  observed_at: text(100),
};
export const TwitchConnectionFieldsSchema = Schema.Union([
  Schema.Struct({ ...base, ...available }).check(exclusiveStatus),
  Schema.Struct({ ...base, ...unavailable }),
  Schema.Struct({
    ...base,
    ...unavailable,
    profile_status: Schema.optional(Schema.Never),
    broadcastUserId: Schema.optional(Schema.Never),
  }),
]).check(
  Schema.makeFilter(
    (fields) =>
      (fields.account_id === fields.broadcaster_user_id &&
        (fields.broadcastUserId === undefined ||
          fields.broadcastUserId === fields.account_id)) ||
      "Connection identity must match the captured account.",
  ),
);
export type TwitchConnectionFields = typeof TwitchConnectionFieldsSchema.Type;
export const twitchConnectionLegacyExample = {
  account_id: "12345",
  broadcaster_user_id: "12345",
  observed_at: "2026-10-23T12:00:00.000Z",
};
export const twitchConnectionUnavailableExample = {
  ...twitchConnectionLegacyExample,
  profile_status: "unavailable",
  broadcastUserId: "12345",
} satisfies TwitchConnectionFields;
export const twitchConnectionExample = {
  ...twitchConnectionLegacyExample,
  profile_status: "available",
  broadcastUserId: "12345",
  broadcastUserName: "channel",
  broadcastUser: "Channel",
  broadcastIsAffiliate: false,
  broadcastIsPartner: true,
} satisfies TwitchConnectionFields;
export const twitchConnectionLabels: Record<TwitchConnectionEvent, string> = {
  "stream3.twitch.account.authenticated": "Twitch · Broadcaster Authenticated",
  "stream3.twitch.eventsub.connected":
    "Twitch · Broadcaster EventSub Connected",
  "stream3.twitch.eventsub.disconnected":
    "Twitch · Broadcaster EventSub Disconnected",
  "stream3.twitch.chat.connected": "Twitch · Broadcaster Chat Connected",
  "stream3.twitch.chat.disconnected": "Twitch · Broadcaster Chat Disconnected",
};
