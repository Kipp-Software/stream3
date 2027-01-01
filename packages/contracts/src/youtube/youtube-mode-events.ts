import * as Schema from "effect/Schema";
import { isAutomationValue } from "../automation/automation-value";
import { isProviderTimestamp } from "../integrations/provider-time";
import { YoutubeModerationIdentitySchema } from "./youtube-moderation";

export const youtubeSponsorOnlyStartedEvent =
  "stream3.youtube.sponsor_only_started";
export const youtubeSponsorOnlyEndedEvent =
  "stream3.youtube.sponsor_only_ended";
export const youtubeModeEvents = [
  youtubeSponsorOnlyStartedEvent,
  youtubeSponsorOnlyEndedEvent,
] as const;
export type YoutubeModeEvent = (typeof youtubeModeEvents)[number];
export function isYoutubeModeEvent(event: string): event is YoutubeModeEvent {
  return youtubeModeEvents.some((candidate) => candidate === event);
}
const id = YoutubeModerationIdentitySchema;
const common = {
  account_id: id,
  broadcaster_user_id: id,
  broadcastUserId: id,
  channel_id: id,
  messageId: id,
  publishedAt: Schema.String.check(
    Schema.isMaxLength(100),
    Schema.makeFilter(isProviderTimestamp),
  ),
  broadcastId: Schema.optional(id),
  "broadcast.id": Schema.optional(id),
};
function consistent(value: {
  account_id: string;
  broadcaster_user_id: string;
  broadcastUserId: string;
  broadcastId?: string;
  "broadcast.id"?: string;
}) {
  return (
    value.account_id === value.broadcaster_user_id &&
    value.account_id === value.broadcastUserId &&
    value.broadcastId === value["broadcast.id"] &&
    isAutomationValue(value)
  );
}
export const YoutubeSponsorOnlyStartedFieldsSchema = Schema.Struct({
  ...common,
  providerType: Schema.Literal("sponsorOnlyModeStartedEvent"),
  status: Schema.Literal("enabled"),
}).check(Schema.makeFilter(consistent));
export const YoutubeSponsorOnlyEndedFieldsSchema = Schema.Struct({
  ...common,
  providerType: Schema.Literal("sponsorOnlyModeEndedEvent"),
  status: Schema.Literal("disabled"),
}).check(Schema.makeFilter(consistent));
export const YoutubeModeFieldsSchema = Schema.Union([
  YoutubeSponsorOnlyStartedFieldsSchema,
  YoutubeSponsorOnlyEndedFieldsSchema,
]);
export type YoutubeSponsorOnlyStartedFields =
  typeof YoutubeSponsorOnlyStartedFieldsSchema.Type;
export type YoutubeSponsorOnlyEndedFields =
  typeof YoutubeSponsorOnlyEndedFieldsSchema.Type;
export type YoutubeModeFields = typeof YoutubeModeFieldsSchema.Type;
export function youtubeModeFieldsSchema(event: YoutubeModeEvent) {
  switch (event) {
    case youtubeSponsorOnlyStartedEvent:
      return YoutubeSponsorOnlyStartedFieldsSchema;
    case youtubeSponsorOnlyEndedEvent:
      return YoutubeSponsorOnlyEndedFieldsSchema;
  }
}
export function youtubeModeMinimalExample(
  event: YoutubeModeEvent,
): YoutubeModeFields {
  const common = {
    account_id: "channel-owner",
    broadcaster_user_id: "channel-owner",
    broadcastUserId: "channel-owner",
    channel_id: "live-chat-example",
    messageId: "mode-example",
    publishedAt: "2026-10-25T16:00:00Z",
  };
  switch (event) {
    case youtubeSponsorOnlyStartedEvent:
      return {
        ...common,
        providerType: "sponsorOnlyModeStartedEvent",
        status: "enabled",
      };
    case youtubeSponsorOnlyEndedEvent:
      return {
        ...common,
        providerType: "sponsorOnlyModeEndedEvent",
        status: "disabled",
      };
  }
}
export function youtubeModeExample(event: YoutubeModeEvent): YoutubeModeFields {
  return {
    ...youtubeModeMinimalExample(event),
    broadcastId: "broadcast-example",
    "broadcast.id": "broadcast-example",
  };
}
