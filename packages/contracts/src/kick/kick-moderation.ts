import * as Schema from "effect/Schema";
const bounded = (max: number) =>
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(max));
export const KickModerationIdentitySchema = Schema.Struct({
  id: bounded(512),
  accountId: Schema.String.check(Schema.isMaxLength(100)),
  incarnation: bounded(100),
  fingerprint: Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/)),
  revision: bounded(100),
});
export type KickModerationIdentity = typeof KickModerationIdentitySchema.Type;
export const KickModerationReasonSchema = Schema.Literals([
  "invalid-payload",
  "expired",
  "identity-conflict",
  "account-mismatch",
  "capacity",
]);
export type KickModerationReason = typeof KickModerationReasonSchema.Type;
export const KickModerationHeadSchema = Schema.Struct({
  ...KickModerationIdentitySchema.fields,
  observedAt: Schema.String.check(Schema.isMaxLength(100)),
  reason: Schema.NullOr(KickModerationReasonSchema),
});
export type KickModerationHead = typeof KickModerationHeadSchema.Type;
export const KickModerationInboxSchema = Schema.Struct({
  connected: Schema.Boolean,
  pending: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
  ),
  head: Schema.NullOr(KickModerationHeadSchema),
});
export type KickModerationInbox = typeof KickModerationInboxSchema.Type;
export const kickModerationEventNames = [
  "stream3.kick.user.banned",
  "stream3.kick.user.timed_out",
] as const;
export type KickModerationEvent = (typeof kickModerationEventNames)[number];
export const isKickModerationEvent = (
  value: string,
): value is KickModerationEvent =>
  kickModerationEventNames.some((event) => event === value);
const common = {
  account_id: "123",
  broadcaster_user_id: "123",
  broadcaster_username: "broadcaster",
  user_id: "789",
  user_name: "viewer",
  moderator_user_id: "456",
  moderator_username: "moderator",
  reason: "",
  created_at: "2026-10-23T12:00:00.250Z",
};
export const kickModerationExamples = {
  "stream3.kick.user.banned": { ...common, expires_at: null },
  "stream3.kick.user.timed_out": {
    ...common,
    expires_at: "2026-10-23T12:05:00.250Z",
    duration_seconds: 300,
  },
} as const;
export const kickModerationLabels = {
  "stream3.kick.user.banned": "Kick user banned",
  "stream3.kick.user.timed_out": "Kick user timed out",
} as const;
export const kickModerationFieldLabels: Record<string, string> = {
  account_id: "Account ID",
  broadcaster_user_id: "Broadcaster ID",
  broadcaster_username: "Broadcaster name",
  user_id: "Viewer ID",
  user_name: "Viewer name",
  moderator_user_id: "Moderator ID",
  moderator_username: "Moderator name",
  reason: "Reason",
  created_at: "Created at",
  expires_at: "Expires at",
  duration_seconds: "Duration (seconds)",
};
