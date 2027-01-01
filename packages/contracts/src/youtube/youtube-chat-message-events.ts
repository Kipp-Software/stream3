import * as Schema from "effect/Schema";
import {
  AutomationRuntimeTextSchema,
  isAutomationValue,
} from "../automation/automation-value";
import { isProviderTimestamp } from "../integrations/provider-time";
import { youtubeEventCommonFields } from "./youtube-support-events";

export const youtubeChatMessageEvent = "stream3.youtube.chat.message";
export function isYoutubeChatMessageEvent(
  event: string,
): event is typeof youtubeChatMessageEvent {
  return event === youtubeChatMessageEvent;
}
export const YoutubeChatMessageFieldsSchema = Schema.Struct({
  ...youtubeEventCommonFields,
  providerType: Schema.Literal("textMessageEvent"),
  publishedAt: Schema.String.check(
    Schema.isMaxLength(100),
    Schema.makeFilter(isProviderTimestamp),
  ),
  message: Schema.optional(AutomationRuntimeTextSchema),
  display_message: Schema.optional(AutomationRuntimeTextSchema),
  has_display_content: Schema.optional(Schema.Boolean),
}).check(
  Schema.makeFilter(
    (value) =>
      value.account_id === value.broadcaster_user_id &&
      value.account_id === value.broadcastUserId &&
      value.broadcastId === value["broadcast.id"] &&
      (value.userId === undefined) === (value.userType === undefined) &&
      value.user === value.author_display_name &&
      value.userProfileUrl === value.author_profile_image_url &&
      value.isModerator === value.isChatModerator &&
      value.userIsSponsor === value.isChatSponsor &&
      isAutomationValue(value),
  ),
);
export type YoutubeChatMessageFields =
  typeof YoutubeChatMessageFieldsSchema.Type;
export const youtubeChatMessageMinimalExample = {
  account_id: "channel-owner",
  broadcaster_user_id: "channel-owner",
  broadcastUserId: "channel-owner",
  channel_id: "live-chat-example",
  messageId: "message-example",
  publishedAt: "2026-10-25T16:00:00Z",
  providerType: "textMessageEvent",
} satisfies YoutubeChatMessageFields;
export const youtubeChatMessageExample = {
  ...youtubeChatMessageMinimalExample,
  broadcastId: "broadcast-example",
  "broadcast.id": "broadcast-example",
  message: "Hello, world!",
  display_message: "Hello, world!",
  has_display_content: true,
  userId: "viewer-example",
  userType: "youtube",
  user: "Alex",
  author_display_name: "Alex",
  isVerified: false,
  isChatOwner: false,
  isModerator: false,
  isChatModerator: false,
  userIsSponsor: false,
  isChatSponsor: false,
} satisfies YoutubeChatMessageFields;
