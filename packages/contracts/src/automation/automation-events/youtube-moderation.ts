import { defineCatalog } from "../automation-catalog-core";
import { defineSchemaEvent } from "../automation-event-fields";
import { youtubeCommonLabels } from "./youtube";
import {
  youtubeModerationFieldsSchema,
  youtubeModerationExample,
  youtubeUserTimedOutEvent,
  type YoutubeModerationEvent,
} from "../../youtube/youtube-moderation-events";
function moderationEvent(event: YoutubeModerationEvent, label: string) {
  return defineSchemaEvent({
    source: "youtube",
    event,
    visibility: "public",
    delivery: "durable",
    payload: youtubeModerationFieldsSchema(event),
    example: youtubeModerationExample(event),
    labels: {
      ...youtubeCommonLabels,
      eventId: "Original moderation message ID",
      banType: "Reported restriction type",
      banDuration: "Duration seconds (source alias)",
      duration: "Duration seconds (WebSocket alias)",
      ban_duration_exact: "Reported exact duration seconds",
      duration_status: "Numeric duration availability",
      "targetUser.id": "Affected viewer ID",
      "targetUser.name": "Affected viewer display name",
      "targetUser.profileImageUrl": "Affected viewer profile image",
      "targetUser.url": "Affected viewer channel URL",
      "moderator.id": "Moderator ID",
      "moderator.name": "Moderator display name",
      "moderator.profileImageUrl": "Moderator profile image",
      "moderator.url": "Moderator channel URL",
      "moderator.isOwner": "Moderator is channel owner",
      "moderator.isModerator": "Moderator flag",
      "moderator.isSponsor": "Moderator is current member",
      "moderator.isVerified": "Moderator verification flag",
    },
    presets: [
      {
        placement: { root: "youtube", group: "moderation" },
        key: `youtube:${event}`,
        event,
        label,
        source: "youtube",
        platform: "youtube",
        ...(event === youtubeUserTimedOutEvent ? { youtubeTimeout: {} } : {}),
      },
    ],
  });
}
export const youtubeModerationAutomationEvents = defineCatalog({
  "youtube:stream3.youtube.user_banned": moderationEvent(
    "stream3.youtube.user_banned",
    "YouTube User Banned",
  ),
  "youtube:stream3.youtube.user_timed_out": moderationEvent(
    "stream3.youtube.user_timed_out",
    "YouTube User Timed Out",
  ),
});
