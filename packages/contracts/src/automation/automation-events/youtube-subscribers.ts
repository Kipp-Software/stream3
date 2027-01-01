import { defineCatalog } from "../automation-catalog-core";
import { defineSchemaEvent } from "../automation-event-fields";
import {
  YoutubeNewSubscriberFieldsSchema,
  youtubeNewSubscriberExample,
  youtubeNewSubscriberEvent,
} from "../../youtube/youtube-subscribers";

export const youtubeSubscriberAutomationEvents = defineCatalog({
  "youtube:stream3.youtube.new_subscriber": defineSchemaEvent({
    source: "youtube",
    event: youtubeNewSubscriberEvent,
    visibility: "public",
    delivery: "durable",
    payload: YoutubeNewSubscriberFieldsSchema,
    example: youtubeNewSubscriberExample,
    labels: {
      account_id: "Subscribed-to account ID",
      broadcaster_user_id: "Subscribed-to channel ID",
      broadcastUserId: "Subscribed-to channel ID (source alias)",
      subscription_id: "Subscription resource ID",
      publishedAt: "Original creation time",
      observed_at: "Observation time (Unix milliseconds)",
      providerType: "Provider resource type",
      coverage: "Subscriber feed coverage",
      userId: "Subscriber channel ID",
      subscriber_id: "Subscriber channel ID (native alias)",
      userType: "User platform",
      user: "Subscriber display name",
      author_display_name: "Subscriber display name (native alias)",
      userProfileUrl: "Returned subscriber profile image",
      author_profile_image_url:
        "Returned subscriber profile image (native alias)",
    },
    presets: [
      {
        placement: { root: "youtube", group: "audience" },
        key: `youtube:${youtubeNewSubscriberEvent}`,
        event: youtubeNewSubscriberEvent,
        source: "youtube",
        platform: "youtube",
        label: "YouTube new subscriber",
      },
    ],
  }),
});
