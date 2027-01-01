import { presencePageFields } from "../automation/automation-presence";
import * as Schema from "effect/Schema";
import {
  TwitchKnownUserSchema,
  TwitchObservedUserAttributes,
  TwitchPresenceUserIdSchema,
  TwitchUserSelectionMinutesSchema,
} from "./twitch-users";
export const twitchPresenceEvent = "stream3.twitch.present_viewers";
export const twitchPresenceDefaultMinutes = 5;
export const twitchPresenceUserLimit = 80;
const interval = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 1, maximum: 10 }),
);
const draftNumber = Schema.Union([
  Schema.Number.check(Schema.isFinite()),
  Schema.String.check(Schema.isMaxLength(30)),
]);
export const twitchPresenceFilterSchema = (draft: boolean) =>
  Schema.Union([
    Schema.Struct({
      mode: Schema.Literal("recent"),
      withinMinutes: draft ? draftNumber : TwitchUserSelectionMinutesSchema,
    }),
    Schema.Struct({
      mode: Schema.Literal("live"),
      intervalMinutes: draft ? draftNumber : interval,
    }),
  ]);
export type TwitchPresenceFilter = Schema.Schema.Type<
  ReturnType<typeof twitchPresenceFilterSchema>
>;
export type TwitchPresenceCriteria =
  | { readonly mode: "recent"; readonly withinMinutes: number }
  | { readonly mode: "live"; readonly intervalMinutes: number };
export function twitchPresenceCriteria(
  value: TwitchPresenceFilter | undefined,
): TwitchPresenceCriteria | undefined {
  if (value === undefined)
    return { mode: "recent", withinMinutes: twitchPresenceDefaultMinutes };
  if (
    value.mode === "recent" &&
    Schema.is(TwitchUserSelectionMinutesSchema)(value.withinMinutes)
  )
    return { mode: "recent", withinMinutes: value.withinMinutes };
  if (value.mode === "live" && Schema.is(interval)(value.intervalMinutes))
    return { mode: "live", intervalMinutes: value.intervalMinutes };
  return;
}
export const TwitchPresenceUserSchema = Schema.Struct({
  id: TwitchKnownUserSchema.fields.id,
  userName: TwitchKnownUserSchema.fields.login,
  display: TwitchKnownUserSchema.fields.name,
  ...TwitchObservedUserAttributes,
});
export type TwitchPresenceUser = typeof TwitchPresenceUserSchema.Type;
const text = (maximum: number) =>
  Schema.String.check(Schema.isMaxLength(maximum));
const time = text(100).check(
  Schema.makeFilter(
    (value) =>
      Number.isFinite(Date.parse(value)) &&
      new Date(Date.parse(value)).toISOString() === value,
  ),
);
const available = Schema.Literals(["available", "unavailable"]);
export function twitchPresenceAttributesStatus(
  users: readonly TwitchPresenceUser[],
): "observed" | "partial" | "unavailable" {
  if (
    users.length &&
    users.every(
      (user) => user.role !== undefined && user.isSubscribed !== undefined,
    )
  )
    return "observed";
  return users.some(
    (user) => user.role !== undefined || user.isSubscribed !== undefined,
  )
    ? "partial"
    : "unavailable";
}
export const TwitchPresenceFieldsSchema = Schema.Struct({
  account_id: TwitchPresenceUserIdSchema,
  broadcaster_user_id: TwitchPresenceUserIdSchema,
  broadcastUserId: TwitchPresenceUserIdSchema,
  ...presencePageFields,
  tick_id: text(160).check(Schema.isMinLength(1)),
  observed_at: time,
  mode: Schema.Literals(["recent", "live"]),
  within_minutes: Schema.optional(TwitchUserSelectionMinutesSchema),
  interval_minutes: interval,
  history_epoch: Schema.NullOr(Schema.String.check(Schema.isUUID())),
  continuity_status: Schema.Literals(["partial", "continuous"]),
  users: Schema.mutable(
    Schema.Array(TwitchPresenceUserSchema).check(
      Schema.isMaxLength(twitchPresenceUserLimit),
    ),
  ),
  active_chat_count: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 0, maximum: twitchPresenceUserLimit }),
  ),
  isTest: Schema.Boolean,
  isLive: Schema.optional(Schema.Boolean),
  viewerCount: Schema.optional(
    Schema.Number.check(
      Schema.isInt(),
      Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
    ),
  ),
  title: Schema.optional(text(2000)),
  live_observed_at: Schema.optional(time),
  viewer_count_observed_at: Schema.optional(time),
  title_observed_at: Schema.optional(time),
  live_status: available,
  viewer_count_status: available,
  title_status: available,
  user_attributes_status: Schema.Literals([
    "observed",
    "partial",
    "unavailable",
  ]),
  category_status: Schema.Literal("unavailable"),
  stream_start_status: Schema.Literal("unavailable"),
  broadcaster_context_status: Schema.Literal("unavailable"),
}).check(
  Schema.makeFilter(
    (value) =>
      value.active_chat_count === value.users.length &&
      new Set(value.users.map((user) => user.id)).size === value.users.length &&
      value.account_id === value.broadcaster_user_id &&
      value.account_id === value.broadcastUserId &&
      (value.live_status === "available") === (value.isLive !== undefined) &&
      (value.live_status === "available") ===
        (value.live_observed_at !== undefined) &&
      (value.viewer_count_status === "available") ===
        (value.viewerCount !== undefined) &&
      (value.viewer_count_status === "available") ===
        (value.viewer_count_observed_at !== undefined) &&
      (value.title_status === "available") === (value.title !== undefined) &&
      (value.title_status === "available") ===
        (value.title_observed_at !== undefined) &&
      value.user_attributes_status ===
        twitchPresenceAttributesStatus(value.users) &&
      (value.mode === "recent"
        ? value.within_minutes !== undefined && value.interval_minutes === 1
        : value.within_minutes === undefined &&
          value.history_epoch === null &&
          value.continuity_status === "partial" &&
          value.user_attributes_status === "unavailable"),
  ),
);
export type TwitchPresenceFields = typeof TwitchPresenceFieldsSchema.Type;
export const twitchPresenceExample = {
  account_id: "123",
  broadcaster_user_id: "123",
  broadcastUserId: "123",
  tick_id: "example-twitch-presence-tick",
  observed_at: "2026-10-25T16:00:00.000Z",
  mode: "recent",
  within_minutes: 5,
  interval_minutes: 1,
  history_epoch: "11111111-1111-4111-8111-111111111111",
  continuity_status: "partial",
  users: [
    {
      id: "456",
      userName: "viewer",
      display: "Viewer",
      role: 1,
      isSubscribed: false,
    },
  ],
  active_chat_count: 1,
  isTest: true,
  isLive: false,
  viewerCount: 0,
  title: "Stream Title",
  live_observed_at: "2026-10-25T15:59:50.000Z",
  viewer_count_observed_at: "2026-10-25T15:59:50.000Z",
  title_observed_at: "2026-10-25T15:59:50.000Z",
  live_status: "available",
  viewer_count_status: "available",
  title_status: "available",
  user_attributes_status: "observed",
  category_status: "unavailable",
  stream_start_status: "unavailable",
  broadcaster_context_status: "unavailable",
} satisfies TwitchPresenceFields;

export function twitchPresenceExampleFor(
  filter?: TwitchPresenceFilter,
): TwitchPresenceFields {
  const selected = twitchPresenceCriteria(filter) ?? {
    mode: "recent",
    withinMinutes: twitchPresenceDefaultMinutes,
  };
  const example = structuredClone(twitchPresenceExample);
  if (selected.mode === "recent")
    return { ...example, within_minutes: selected.withinMinutes };
  const { within_minutes: _minutes, ...fields } = example;
  return {
    ...fields,
    mode: "live",
    interval_minutes: selected.intervalMinutes,
    history_epoch: null,
    users: example.users.map(
      ({ role: _role, isSubscribed: _subscription, ...user }) => user,
    ),
    user_attributes_status: "unavailable",
  };
}
