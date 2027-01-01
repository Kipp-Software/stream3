import { observedHistoryUserLimit } from "../automation/audience-stats";
import { presencePageFields } from "../automation/automation-presence";
import * as Schema from "effect/Schema";
import { isAutomationValue } from "../automation/automation-value";
import { isProviderTimestamp } from "../integrations/provider-time";
import { YoutubeModerationIdentitySchema } from "./youtube-moderation";

export const youtubeKnownUserLimit = 10000;
export const youtubeKnownAccountLimit = 32;
export const youtubePresenceUserLimit = 80;
export const youtubePresenceDefaultMinutes = 5;
export const youtubePresenceEvent = "stream3.youtube.present_viewers";
const integer = (minimum: number, maximum = Number.MAX_SAFE_INTEGER) =>
  Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum, maximum }));
const id = YoutubeModerationIdentitySchema;
const name = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(200),
);
const role = Schema.Literals([1, 3, 4]);
export const YoutubeKnownUserSchema = Schema.Struct({
  platform: Schema.Literal("youtube"),
  id,
  name: Schema.optional(name),
  role: Schema.optional(role),
  isSponsor: Schema.optional(Schema.Boolean),
});
export type YoutubeKnownUser = typeof YoutubeKnownUserSchema.Type;
export const YoutubeKnownUsersStatusSchema = Schema.Struct({
  accounts: Schema.Array(
    Schema.Struct({
      accountId: id,
      epoch: Schema.String.check(Schema.isUUID()),
      userCount: integer(0, observedHistoryUserLimit),
      lastActiveAt: integer(0),
    }),
  ).check(Schema.isMaxLength(youtubeKnownAccountLimit)),
  userCount: integer(0, observedHistoryUserLimit),
  userLimit: Schema.Literal(observedHistoryUserLimit),
  accountLimit: Schema.Literal(youtubeKnownAccountLimit),
});
export type YoutubeKnownUsersStatus = typeof YoutubeKnownUsersStatusSchema.Type;
export const YoutubeKnownUsersForgetSchema = Schema.Struct({
  accountId: id,
  expectedEpoch: Schema.String.check(Schema.isUUID()),
  confirmed: Schema.Literal(true),
});
export type YoutubeKnownUsersForget = typeof YoutubeKnownUsersForgetSchema.Type;
const minutes = integer(1, 1440);
const draftNumber = Schema.Union([
  Schema.Number.check(Schema.isFinite()),
  Schema.String.check(Schema.isMaxLength(30)),
]);
export const youtubePresenceFilterSchema = (draft: boolean) =>
  Schema.Struct({ withinMinutes: draft ? draftNumber : minutes });
export type YoutubePresenceFilter = Schema.Schema.Type<
  ReturnType<typeof youtubePresenceFilterSchema>
>;
export type YoutubePresenceCriteria = { readonly withinMinutes: number };
export function youtubePresenceCriteria(
  filter?: YoutubePresenceFilter,
): YoutubePresenceCriteria | undefined {
  if (filter === undefined)
    return { withinMinutes: youtubePresenceDefaultMinutes };
  return Schema.is(minutes)(filter.withinMinutes)
    ? { withinMinutes: filter.withinMinutes }
    : undefined;
}
export function isYoutubePresenceEvent(
  event: string,
): event is typeof youtubePresenceEvent {
  return event === youtubePresenceEvent;
}
export const YoutubePresenceUserSchema = Schema.Struct({
  id,
  display: Schema.optional(name),
  role: Schema.optional(role),
  isSubscribed: Schema.optional(Schema.Boolean),
});
export type YoutubePresenceUser = typeof YoutubePresenceUserSchema.Type;
export function youtubePresenceAttributesStatus(
  users: readonly YoutubePresenceUser[],
): "observed" | "partial" | "unavailable" {
  if (
    users.length &&
    users.every(
      (user) =>
        user.display !== undefined &&
        user.role !== undefined &&
        user.isSubscribed !== undefined,
    )
  )
    return "observed";
  return users.some(
    (user) =>
      user.display !== undefined ||
      user.role !== undefined ||
      user.isSubscribed !== undefined,
  )
    ? "partial"
    : "unavailable";
}
const time = Schema.String.check(
  Schema.isMaxLength(100),
  Schema.makeFilter(isProviderTimestamp),
);
export const YoutubePresenceFieldsSchema = Schema.Struct({
  account_id: id,
  broadcaster_user_id: id,
  broadcastUserId: id,
  broadcastId: Schema.optional(id),
  "broadcast.id": Schema.optional(id),
  ...presencePageFields,
  tick_id: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(160)),
  observed_at: time,
  within_minutes: minutes,
  interval_minutes: Schema.Literal(1),
  history_epoch: Schema.NullOr(Schema.String.check(Schema.isUUID())),
  continuity_status: Schema.Literals(["partial", "continuous"]),
  users: Schema.mutable(
    Schema.Array(YoutubePresenceUserSchema).check(
      Schema.isMaxLength(youtubePresenceUserLimit),
    ),
  ),
  active_chat_count: integer(0, youtubePresenceUserLimit),
  isTest: Schema.Boolean,
  isLive: Schema.optional(Schema.Boolean),
  live_status: Schema.Literals(["available", "unavailable"]),
  live_observed_at: Schema.optional(time),
  user_attributes_status: Schema.Literals([
    "observed",
    "partial",
    "unavailable",
  ]),
}).check(
  Schema.makeFilter(
    (value) =>
      value.account_id === value.broadcaster_user_id &&
      value.account_id === value.broadcastUserId &&
      value.broadcastId === value["broadcast.id"] &&
      value.active_chat_count === value.users.length &&
      new Set(value.users.map((user) => user.id)).size === value.users.length &&
      (value.live_status === "available") === (value.isLive !== undefined) &&
      (value.live_status === "available") ===
        (value.live_observed_at !== undefined) &&
      value.user_attributes_status ===
        youtubePresenceAttributesStatus(value.users) &&
      isAutomationValue(value),
  ),
);
export type YoutubePresenceFields = typeof YoutubePresenceFieldsSchema.Type;
export const youtubePresenceExample = {
  account_id: "channel-owner",
  broadcaster_user_id: "channel-owner",
  broadcastUserId: "channel-owner",
  broadcastId: "broadcast-example",
  "broadcast.id": "broadcast-example",
  tick_id: "example-youtube-presence-tick",
  observed_at: "2026-10-25T16:00:00.000Z",
  within_minutes: 5,
  interval_minutes: 1,
  history_epoch: "11111111-1111-4111-8111-111111111111",
  continuity_status: "partial",
  users: [
    { id: "viewer-example", display: "Alex", role: 1, isSubscribed: false },
  ],
  active_chat_count: 1,
  isTest: true,
  isLive: false,
  live_status: "available",
  live_observed_at: "2026-10-25T15:59:50.000Z",
  user_attributes_status: "observed",
} satisfies YoutubePresenceFields;
export function youtubePresenceExampleFor(
  filter?: YoutubePresenceFilter,
): YoutubePresenceFields {
  return {
    ...structuredClone(youtubePresenceExample),
    within_minutes: (
      youtubePresenceCriteria(filter) ?? {
        withinMinutes: youtubePresenceDefaultMinutes,
      }
    ).withinMinutes,
  };
}
