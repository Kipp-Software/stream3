import { presencePageFields } from "../automation/automation-presence";
import * as Schema from "effect/Schema";
import { KickKnownUserSchema } from "./kick-users";
import { KickUserIdSchema } from "./kick-ban";
import { KickCategoryThumbnailSchema } from "./kick-channel";

export const kickPresenceEvent = "stream3.kick.present_viewers";
export const kickPresenceDefaultMinutes = 5;
export const kickPresenceUserLimit = 100;
const minutes = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 1, maximum: 1440 }),
);
export const kickPresenceFilterSchema = (draft: boolean) =>
  Schema.Struct({
    withinMinutes: draft
      ? Schema.Union([
          Schema.Number.check(Schema.isFinite()),
          Schema.String.check(Schema.isMaxLength(30)),
        ])
      : minutes,
  });
export function kickPresenceMinutes(
  filter: { readonly withinMinutes: number | string } | undefined,
): number | undefined {
  if (!filter) return kickPresenceDefaultMinutes;
  return Schema.is(minutes)(filter.withinMinutes)
    ? (filter.withinMinutes as number)
    : undefined;
}
export const KickPresenceUserSchema = Schema.Struct({
  id: KickKnownUserSchema.fields.id,
  userName: KickKnownUserSchema.fields.login,
  display: KickKnownUserSchema.fields.name,
  role: KickKnownUserSchema.fields.role,
  isSubscribed: KickKnownUserSchema.fields.isSubscribed,
  attributes_observed_at: Schema.optional(
    Schema.String.check(
      Schema.isMaxLength(100),
      Schema.makeFilter(
        (value) =>
          Number.isFinite(Date.parse(value)) &&
          new Date(Date.parse(value)).toISOString() === value,
      ),
    ),
  ),
});
export type KickPresenceUser = typeof KickPresenceUserSchema.Type;
const text = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const timestamp = text(100).check(
  Schema.makeFilter(
    (value) =>
      Number.isFinite(Date.parse(value)) &&
      new Date(Date.parse(value)).toISOString() === value,
  ),
);
const available = Schema.Literals(["available", "unavailable"]);
export const KickPresenceFieldsSchema = Schema.Struct({
  account_id: KickUserIdSchema,
  broadcaster_user_id: KickUserIdSchema,
  broadcastUserId: KickUserIdSchema,
  ...presencePageFields,
  tick_id: text(160).check(Schema.isMinLength(1)),
  observed_at: timestamp,
  within_minutes: minutes,
  history_epoch: Schema.NullOr(Schema.String.check(Schema.isUUID())),
  continuity_status: Schema.Literals(["partial", "continuous"]),
  users: Schema.mutable(
    Schema.Array(KickPresenceUserSchema).check(
      Schema.isMaxLength(kickPresenceUserLimit),
    ),
  ),
  active_chat_count: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 0, maximum: kickPresenceUserLimit }),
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
  categoryName: Schema.optional(text(2000)),
  categoryId: Schema.optional(KickUserIdSchema),
  categoryThumbnail: Schema.optional(KickCategoryThumbnailSchema),
  startedAt: Schema.optional(timestamp),
  stream_start_observed_at: Schema.optional(timestamp),
  broadcastUser: Schema.optional(text(200)),
  broadcastUsername: Schema.optional(text(200)),
  broadcastUserProfileImage: Schema.optional(KickCategoryThumbnailSchema),
  broadcaster_observed_at: Schema.optional(timestamp),
  broadcaster_profile_observed_at: Schema.optional(timestamp),
  category_observed_at: Schema.optional(timestamp),
  live_observed_at: Schema.optional(timestamp),
  viewer_count_observed_at: Schema.optional(timestamp),
  title_observed_at: Schema.optional(timestamp),
  live_status: available,
  viewer_count_status: available,
  title_status: available,
  user_attributes_status: Schema.Literals([
    "available",
    "partial",
    "unavailable",
    "overflow",
  ]),
  category_status: available,
  stream_start_status: available,
  broadcaster_context_status: available,
}).check(
  Schema.makeFilter(
    (value) =>
      (value.category_status === "available") ===
        (value.categoryName !== undefined) &&
      (value.category_status === "available") ===
        (value.category_observed_at !== undefined) &&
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
        (value.title_observed_at !== undefined),
  ),
);
export type KickPresenceFields = typeof KickPresenceFieldsSchema.Type;
export const kickPresenceExample = {
  account_id: "123",
  broadcaster_user_id: "123",
  broadcastUserId: "123",
  tick_id: "example-kick-presence-tick",
  observed_at: "2026-10-25T16:00:00.000Z",
  within_minutes: 5,
  history_epoch: "11111111-1111-4111-8111-111111111111",
  continuity_status: "partial",
  users: [{ id: "456", userName: "viewer", display: "Viewer" }],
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
  user_attributes_status: "unavailable",
  category_status: "unavailable",
  stream_start_status: "unavailable",
  broadcaster_context_status: "unavailable",
} satisfies KickPresenceFields;
