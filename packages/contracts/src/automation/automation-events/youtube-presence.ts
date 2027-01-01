import { presencePageLabels } from "../automation-presence";
import { defineCatalog } from "../automation-catalog-core";
import { defineSchemaEvent } from "../automation-event-fields";
import {
  YoutubePresenceFieldsSchema,
  youtubePresenceExample,
  youtubePresenceExampleFor,
  youtubePresenceEvent,
} from "../../youtube/youtube-presence";

export const youtubePresenceAutomationEvents = defineCatalog({
  "youtube:stream3.youtube.present_viewers": defineSchemaEvent({
    source: "youtube",
    event: youtubePresenceEvent,
    visibility: "public",
    delivery: "ephemeral",
    payload: YoutubePresenceFieldsSchema,
    example: youtubePresenceExample,
    exampleFor: ({ trigger }) =>
      youtubePresenceExampleFor(trigger.youtubePresence),
    labels: {
      account_id: "Account ID",
      broadcaster_user_id: "Broadcaster ID",
      broadcastUserId: "Broadcaster ID (source alias)",
      broadcastId: "Selected broadcast ID",
      "broadcast.id": "Selected broadcast ID (native alias)",
      ...presencePageLabels,
      tick_id: "Snapshot ID",
      observed_at: "Snapshot time",
      within_minutes: "Activity window (minutes)",
      interval_minutes: "Snapshot interval (minutes)",
      history_epoch: "History epoch",
      continuity_status: "Observation continuity",
      users: "Observed chat participants",
      active_chat_count: "Chat participant count",
      isTest: "Test snapshot",
      isLive: "Stream live",
      live_status: "Live status availability",
      live_observed_at: "Live status observation",
      user_attributes_status: "Observed user attributes availability",
    },
    presets: [
      {
        placement: { root: "youtube", group: "audience" },
        key: `youtube:${youtubePresenceEvent}`,
        event: youtubePresenceEvent,
        source: "youtube",
        platform: "youtube",
        label: "YouTube present viewers",
      },
    ],
  }),
});
