import { defineCatalog } from "../automation-catalog-core";
import { defineSchemaEvent } from "../automation-event-fields";
import { youtubeCommonLabels } from "./youtube";
import {
  YoutubeChatMessageFieldsSchema,
  youtubeChatMessageExample,
  youtubeChatMessageEvent,
} from "../../youtube/youtube-chat-message-events";
export const youtubeChatMessageAutomationEvents = defineCatalog({
  "youtube:stream3.youtube.chat.message": defineSchemaEvent({
    source: "youtube",
    event: youtubeChatMessageEvent,
    visibility: "public",
    delivery: "durable",
    payload: YoutubeChatMessageFieldsSchema,
    example: youtubeChatMessageExample,
    labels: {
      ...youtubeCommonLabels,
      message: "Original message text",
      display_message: "Returned display text",
      has_display_content: "Reported display-content flag",
    },
    presets: [
      {
        placement: { root: "youtube", group: "chat" },
        key: `youtube:${youtubeChatMessageEvent}`,
        event: youtubeChatMessageEvent,
        label: "YouTube Message / raw source",
        source: "youtube",
        platform: "youtube",
      },
    ],
  }),
});
