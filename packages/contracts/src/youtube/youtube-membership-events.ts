import * as Schema from "effect/Schema";
import { YoutubeModerationIdentitySchema } from "./youtube-moderation";
import { youtubeEventCommonFields } from "./youtube-support-events";
import { isProviderTimestamp } from "../integrations/provider-time";

export const youtubeNewSponsorEvent = "stream3.youtube.new_sponsor";
export const youtubeMembershipGiftEvent = "stream3.youtube.membership_gift";
export const youtubeGiftMembershipReceivedEvent =
  "stream3.youtube.gift_membership_received";
export const youtubeMemberMilestoneEvent = "stream3.youtube.member_milestone";
export const youtubeMembershipEvents = [
  youtubeNewSponsorEvent,
  youtubeMembershipGiftEvent,
  youtubeGiftMembershipReceivedEvent,
  youtubeMemberMilestoneEvent,
] as const;
export type YoutubeMembershipEvent = (typeof youtubeMembershipEvents)[number];
export function isYoutubeMembershipEvent(
  event: string,
): event is YoutubeMembershipEvent {
  return youtubeMembershipEvents.some((candidate) => candidate === event);
}
const text = Schema.String.check(Schema.isMaxLength(2000));
const unsigned = (maximum: number) =>
  Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 0, maximum }),
  );
export const YoutubeMembershipCountSchema = unsigned(2147483647);
export const YoutubeMembershipMonthsSchema = unsigned(4294967295);
const common = {
  ...youtubeEventCommonFields,
  publishedAt: Schema.String.check(
    Schema.isMaxLength(100),
    Schema.makeFilter(isProviderTimestamp),
  ),
};
const consistent = (value: {
  account_id: string;
  broadcaster_user_id: string;
  broadcastUserId: string;
  broadcastId?: string;
  "broadcast.id"?: string;
}) =>
  value.account_id === value.broadcaster_user_id &&
  value.account_id === value.broadcastUserId &&
  value.broadcastId === value["broadcast.id"];
export const YoutubeNewSponsorFieldsSchema = Schema.Struct({
  ...common,
  providerType: Schema.Literal("newSponsorEvent"),
  classification: Schema.Literals(["new", "upgrade", "unknown"]),
  canonical_status: Schema.Literals(["available", "unavailable"]),
  isUpgrade: Schema.optional(Schema.Boolean),
  levelName: Schema.optional(text),
}).check(
  Schema.makeFilter(
    (value) =>
      consistent(value) &&
      (value.isUpgrade === undefined
        ? value.classification === "unknown" &&
          value.canonical_status === "unavailable"
        : value.classification === (value.isUpgrade ? "upgrade" : "new") &&
          value.canonical_status === "available"),
  ),
);
export const YoutubeMembershipGiftFieldsSchema = Schema.Struct({
  ...common,
  providerType: Schema.Literal("membershipGiftingEvent"),
  classification: Schema.Literal("gift"),
  canonical_status: Schema.Literals(["available", "unavailable"]),
  id: YoutubeModerationIdentitySchema,
  count: Schema.optional(YoutubeMembershipCountSchema),
  tier: Schema.optional(text),
}).check(
  Schema.makeFilter(
    (value) =>
      consistent(value) &&
      value.id === value.messageId &&
      (value.count === undefined
        ? value.canonical_status === "unavailable"
        : value.canonical_status === "available"),
  ),
);
export const YoutubeGiftMembershipReceivedFieldsSchema = Schema.Struct({
  ...common,
  providerType: Schema.Literal("giftMembershipReceivedEvent"),
  classification: Schema.Literal("gift_received"),
  canonical_status: Schema.Literal("available"),
  /** Native own message ID; the source documentation's gifting-event wording is ambiguous. */
  id: YoutubeModerationIdentitySchema,
  tier: Schema.optional(text),
  gifterUserId: Schema.optional(YoutubeModerationIdentitySchema),
  gifterUserType: Schema.optional(Schema.Literal("youtube")),
  associatedMembershipGiftingMessageId: Schema.optional(
    YoutubeModerationIdentitySchema,
  ),
}).check(
  Schema.makeFilter(
    (value) =>
      consistent(value) &&
      value.id === value.messageId &&
      (value.gifterUserId !== undefined) ===
        (value.gifterUserType !== undefined),
  ),
);
export const YoutubeMemberMilestoneFieldsSchema = Schema.Struct({
  ...common,
  providerType: Schema.Literal("memberMilestoneChatEvent"),
  classification: Schema.Literal("milestone"),
  canonical_status: Schema.Literal("available"),
  months: Schema.optional(YoutubeMembershipMonthsSchema),
  levelName: Schema.optional(text),
  message: Schema.optional(text),
}).check(Schema.makeFilter(consistent));
export const YoutubeMembershipFieldsSchema = Schema.Union([
  YoutubeNewSponsorFieldsSchema,
  YoutubeMembershipGiftFieldsSchema,
  YoutubeGiftMembershipReceivedFieldsSchema,
  YoutubeMemberMilestoneFieldsSchema,
]);
export type YoutubeNewSponsorFields = typeof YoutubeNewSponsorFieldsSchema.Type;
export type YoutubeMembershipGiftFields =
  typeof YoutubeMembershipGiftFieldsSchema.Type;
export type YoutubeGiftMembershipReceivedFields =
  typeof YoutubeGiftMembershipReceivedFieldsSchema.Type;
export type YoutubeMemberMilestoneFields =
  typeof YoutubeMemberMilestoneFieldsSchema.Type;
export type YoutubeMembershipFields = typeof YoutubeMembershipFieldsSchema.Type;
export type YoutubeMembershipClassification =
  YoutubeMembershipFields["classification"];
const exampleCommon = {
  account_id: "channel-owner",
  broadcaster_user_id: "channel-owner",
  broadcastUserId: "channel-owner",
  channel_id: "live-chat-example",
  messageId: "membership-example",
  publishedAt: "2026-10-25T16:00:00Z",
  broadcastId: "broadcast-example",
  "broadcast.id": "broadcast-example",
  userId: "member-example",
  userType: "youtube" as const,
  user: "Alex",
  author_display_name: "Alex",
  userIsSponsor: false,
  isChatSponsor: false,
  isModerator: false,
  isChatModerator: false,
};
export const youtubeNewSponsorExample = {
  ...exampleCommon,
  providerType: "newSponsorEvent",
  classification: "new",
  canonical_status: "available",
  isUpgrade: false,
  levelName: "Gold",
} satisfies YoutubeNewSponsorFields;
export const youtubeMembershipUpgradeExample = {
  ...youtubeNewSponsorExample,
  classification: "upgrade",
  isUpgrade: true,
} satisfies YoutubeNewSponsorFields;
export const youtubeMembershipGiftExample = {
  ...exampleCommon,
  providerType: "membershipGiftingEvent",
  classification: "gift",
  canonical_status: "available",
  id: exampleCommon.messageId,
  count: 5,
  tier: "Gold",
} satisfies YoutubeMembershipGiftFields;
export const youtubeGiftMembershipReceivedExample = {
  ...exampleCommon,
  providerType: "giftMembershipReceivedEvent",
  classification: "gift_received",
  canonical_status: "available",
  id: exampleCommon.messageId,
  tier: "Gold",
  gifterUserId: "gifter-example",
  gifterUserType: "youtube",
  associatedMembershipGiftingMessageId: "purchase-example",
} satisfies YoutubeGiftMembershipReceivedFields;
export const youtubeMemberMilestoneExample = {
  ...exampleCommon,
  providerType: "memberMilestoneChatEvent",
  classification: "milestone",
  canonical_status: "available",
  months: 6,
  levelName: "Gold",
  message: "Great stream!",
} satisfies YoutubeMemberMilestoneFields;
export function youtubeMembershipExample(
  event: YoutubeMembershipEvent,
): YoutubeMembershipFields {
  switch (event) {
    case youtubeNewSponsorEvent:
      return { ...youtubeNewSponsorExample };
    case youtubeMembershipGiftEvent:
      return { ...youtubeMembershipGiftExample };
    case youtubeGiftMembershipReceivedEvent:
      return { ...youtubeGiftMembershipReceivedExample };
    case youtubeMemberMilestoneEvent:
      return { ...youtubeMemberMilestoneExample };
  }
}
export function youtubeMembershipMinimalExample(
  event: YoutubeMembershipEvent,
): YoutubeMembershipFields {
  const base = {
    account_id: "channel-owner",
    broadcaster_user_id: "channel-owner",
    broadcastUserId: "channel-owner",
    channel_id: "live-chat-example",
    messageId: "membership-example",
    publishedAt: "2026-10-25T16:00:00Z",
  };
  switch (event) {
    case youtubeNewSponsorEvent:
      return {
        ...base,
        providerType: "newSponsorEvent",
        classification: "unknown",
        canonical_status: "unavailable",
      };
    case youtubeMembershipGiftEvent:
      return {
        ...base,
        providerType: "membershipGiftingEvent",
        classification: "gift",
        canonical_status: "unavailable",
        id: base.messageId,
      };
    case youtubeGiftMembershipReceivedEvent:
      return {
        ...base,
        providerType: "giftMembershipReceivedEvent",
        classification: "gift_received",
        canonical_status: "available",
        id: base.messageId,
      };
    case youtubeMemberMilestoneEvent:
      return {
        ...base,
        providerType: "memberMilestoneChatEvent",
        classification: "milestone",
        canonical_status: "available",
      };
  }
}
