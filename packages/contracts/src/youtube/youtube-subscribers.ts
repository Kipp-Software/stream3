import * as Schema from "effect/Schema";
import { isAutomationValue } from "../automation/automation-value";
import {
  isProviderTimestamp,
  providerInstantNanoseconds,
} from "../integrations/provider-time";
import { YoutubeModerationIdentitySchema } from "./youtube-moderation";
import { youtubeEventCommonFields } from "./youtube-support-events";

export const youtubeNewSubscriberEvent = "stream3.youtube.new_subscriber";
export function isYoutubeNewSubscriberEvent(
  event: string,
): event is typeof youtubeNewSubscriberEvent {
  return event === youtubeNewSubscriberEvent;
}
const id = YoutubeModerationIdentitySchema;
const integer = (maximum = Number.MAX_SAFE_INTEGER) =>
  Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 0, maximum }),
  );
const time = Schema.String.check(
  Schema.isMaxLength(100),
  Schema.makeFilter(isProviderTimestamp),
);
export const YoutubeSubscriberAnchorSchema = Schema.Struct({
  accountId: id,
  subscriptionId: id,
  subscriberId: id,
  publishedAt: time,
});
export type YoutubeSubscriberAnchor = typeof YoutubeSubscriberAnchorSchema.Type;
/** Creation identity excludes mutable profile fields and equivalent timestamp spellings. */
export function youtubeSubscriberAnchorKey(
  anchor: YoutubeSubscriberAnchor,
): string {
  return JSON.stringify([
    anchor.accountId,
    anchor.subscriptionId,
    anchor.subscriberId,
    providerInstantNanoseconds(anchor.publishedAt).toString(),
  ]);
}
export const YoutubeNewSubscriberFieldsSchema = Schema.Struct({
  account_id: id,
  broadcaster_user_id: id,
  broadcastUserId: id,
  subscription_id: id,
  publishedAt: time,
  observed_at: integer(),
  providerType: Schema.Literal("subscription"),
  coverage: Schema.Literal("limited"),
  userId: id,
  subscriber_id: id,
  userType: Schema.Literal("youtube"),
  user: Schema.optional(Schema.String.check(Schema.isMaxLength(200))),
  author_display_name: Schema.optional(
    Schema.String.check(Schema.isMaxLength(200)),
  ),
  userProfileUrl: youtubeEventCommonFields.userProfileUrl,
  author_profile_image_url: youtubeEventCommonFields.author_profile_image_url,
}).check(
  Schema.makeFilter(
    (value) =>
      value.account_id === value.broadcaster_user_id &&
      value.account_id === value.broadcastUserId &&
      value.userId === value.subscriber_id &&
      value.user === value.author_display_name &&
      value.userProfileUrl === value.author_profile_image_url &&
      Date.parse(value.publishedAt) >= 0 &&
      Date.parse(value.publishedAt) <= value.observed_at + 30000 &&
      isAutomationValue(value),
  ),
);
export type YoutubeNewSubscriberFields =
  typeof YoutubeNewSubscriberFieldsSchema.Type;
export const youtubeNewSubscriberMinimalExample = {
  account_id: "channel-owner",
  broadcaster_user_id: "channel-owner",
  broadcastUserId: "channel-owner",
  subscription_id: "subscription-example",
  publishedAt: "2026-10-25T16:00:00Z",
  observed_at: Date.parse("2026-10-25T16:00:10Z"),
  providerType: "subscription",
  coverage: "limited",
  userId: "subscriber-example",
  subscriber_id: "subscriber-example",
  userType: "youtube",
} satisfies YoutubeNewSubscriberFields;
export const youtubeNewSubscriberExample = {
  ...youtubeNewSubscriberMinimalExample,
  user: "Alex",
  author_display_name: "Alex",
  userProfileUrl: "https://example.com/subscriber.png",
  author_profile_image_url: "https://example.com/subscriber.png",
} satisfies YoutubeNewSubscriberFields;
export const YoutubeSubscriberObserverStatusSchema = Schema.Struct({
  accountId: Schema.NullOr(id),
  state: Schema.Literals(["inactive", "listening", "paused", "auth-required"]),
  coverage: Schema.Literal("limited"),
  pending: Schema.Boolean,
  lastAcceptedAt: Schema.NullOr(integer()),
  nextDueAt: Schema.NullOr(integer()),
  activationCutoff: Schema.NullOr(integer()),
  lastScanCount: Schema.NullOr(integer(1600)),
  lastNewCount: Schema.NullOr(integer(1600)),
  lastAmbiguousCount: Schema.NullOr(integer(1600)),
  error: Schema.optional(Schema.String.check(Schema.isMaxLength(1000))),
});
export type YoutubeSubscriberObserverStatus =
  typeof YoutubeSubscriberObserverStatusSchema.Type;
