import { defineCatalog } from "../automation-catalog-core";
import { defineSchemaEvent } from "../automation-event-fields";
import {
  youtubeBroadcastFieldsSchema,
  youtubeBroadcastExample,
  type YoutubeBroadcastEvent,
} from "../../youtube/youtube-broadcast-events";

function broadcastEvent<const E extends YoutubeBroadcastEvent>(
  event: E,
  label: string,
) {
  return defineSchemaEvent({
    source: "youtube",
    event,
    visibility: "public",
    delivery: "durable",
    payload: youtubeBroadcastFieldsSchema(event),
    example: youtubeBroadcastExample(event),
    labels: {
      account_id: "Account ID",
      broadcastUserId: "Broadcaster ID (source alias)",
      broadcastUserProfileImage: "Broadcaster profile image",
      broadcastId: "Broadcast ID",
      "broadcast.id": "Broadcast ID (source alias)",
      "broadcast.title": "Broadcast title",
      "broadcast.description": "Broadcast description",
      "broadcast.privacy": "Privacy",
      "broadcast.status": "Lifecycle status",
      "broadcast.publishedAt": "Published time",
      "broadcast.defaultLanguage": "Default language",
      "broadcast.defaultAudioLanguage": "Default audio language",
      "broadcast.tags": "Tags (comma-delimited source alias)",
      live_chat_id: "Live chat ID",
      scheduled_start_time: "Scheduled start time",
      scheduled_end_time: "Scheduled end time",
      actual_start_time: "Actual start time",
      actual_end_time: "Actual end time",
      observed_at: "Local observation time",
      continuity: "Observation continuity",
      reason: "Transition reason",
      likeCount: "Likes",
      dislikeCount: "Dislikes",
      viewCount: "Views",
      favoriteCount: "Favorites",
      commentCount: "Comments",
      concurrentViewers: "Concurrent viewers",
      statistics_exact: "Exact reported statistics",
    },
    presets: [
      {
        placement: { root: "youtube", group: "audience" },
        event,
        key: `youtube:${event}` as const,
        label,
        source: "youtube",
        platform: "youtube",
      },
    ],
  });
}

export const youtubeBroadcastAutomationEvents = defineCatalog({
  "youtube:stream3.youtube.broadcast_added": broadcastEvent(
    "stream3.youtube.broadcast_added",
    "YouTube Broadcast Added / inventory",
  ),
  "youtube:stream3.youtube.broadcast_removed": broadcastEvent(
    "stream3.youtube.broadcast_removed",
    "YouTube Broadcast Removed / inventory",
  ),
  "youtube:stream3.youtube.broadcast_started": broadcastEvent(
    "stream3.youtube.broadcast_started",
    "YouTube Broadcast Started",
  ),
  "youtube:stream3.youtube.broadcast_ended": broadcastEvent(
    "stream3.youtube.broadcast_ended",
    "YouTube Broadcast Ended",
  ),
  "youtube:stream3.youtube.broadcast_monitoring_started": broadcastEvent(
    "stream3.youtube.broadcast_monitoring_started",
    "YouTube Broadcast Monitoring Started",
  ),
  "youtube:stream3.youtube.broadcast_monitoring_ended": broadcastEvent(
    "stream3.youtube.broadcast_monitoring_ended",
    "YouTube Broadcast Monitoring Ended",
  ),
  "youtube:stream3.youtube.broadcast_statistics_updated": broadcastEvent(
    "stream3.youtube.broadcast_statistics_updated",
    "YouTube Broadcast Statistics Updated",
  ),
  "youtube:stream3.youtube.broadcast_updated": broadcastEvent(
    "stream3.youtube.broadcast_updated",
    "YouTube Broadcast Updated",
  ),
});
