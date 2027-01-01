import * as Schema from "effect/Schema";
import { defineCatalog } from "../automation-catalog-core";
import { defineSchemaEvent } from "../automation-event-fields";

const id = Schema.NonEmptyString.check(Schema.isMaxLength(1024));
function firstMessage(source: "twitch" | "kick" | "youtube") {
  const event = `stream3.${source}.first_message`;
  return defineSchemaEvent({
    source,
    event,
    visibility: "public",
    delivery: "durable",
    payload: Schema.Struct({
      account_id: id,
      channel_id: id,
      user_id: id,
      message_id: id,
      broadcast_id: Schema.optional(id),
    }),
    labels: {
      account_id: "Broadcaster account ID",
      channel_id: "Chat ID",
      user_id: "Viewer ID",
      message_id: "First observed message ID",
      broadcast_id: "Live session ID",
    },
    example: {
      account_id: "123",
      channel_id: "123",
      user_id: "456",
      message_id: "message-1",
      broadcast_id: "broadcast-1",
    },
    presets: [
      {
        placement: { root: source, group: "chat" },
        key: `${source}:${event}`,
        event,
        source,
        platform: source,
        label: "First observed message in session",
      },
    ],
  });
}
function kickConnection(event: string, label: string) {
  return defineSchemaEvent({
    source: "kick",
    event,
    visibility: "public",
    delivery: "durable",
    payload: Schema.Struct({ account_id: id, observed_at: Schema.Number }),
    example: { account_id: "123", observed_at: 1777777100000 },
    labels: {
      account_id: "Broadcaster account ID",
      observed_at: "Observed at (Unix milliseconds)",
    },
    presets: [
      {
        placement: { root: "kick", group: "chat" },
        key: `kick:${event}`,
        event,
        source: "kick",
        platform: "kick",
        label,
      },
    ],
  });
}
export const accountSignalEvents = defineCatalog({
  "kick:stream3.kick.account.authenticated": kickConnection(
    "stream3.kick.account.authenticated",
    "Kick broadcaster authenticated",
  ),
  "kick:stream3.kick.chat.connected": kickConnection(
    "stream3.kick.chat.connected",
    "Kick chat connected",
  ),
  "kick:stream3.kick.chat.disconnected": kickConnection(
    "stream3.kick.chat.disconnected",
    "Kick chat disconnected",
  ),
  "twitch:stream3.twitch.first_message": firstMessage("twitch"),
  "kick:stream3.kick.first_message": firstMessage("kick"),
  "youtube:stream3.youtube.first_message": firstMessage("youtube"),
  "youtube:stream3.youtube.message_deleted": defineSchemaEvent({
    source: "youtube",
    event: "stream3.youtube.message_deleted",
    visibility: "public",
    delivery: "durable",
    payload: Schema.Struct({
      account_id: id,
      channel_id: id,
      broadcast_id: id,
      message_id: id,
      source_type: Schema.Literals(["tombstone", "messageDeletedEvent"]),
    }),
    example: {
      account_id: "creator",
      channel_id: "chat",
      broadcast_id: "video",
      message_id: "message",
      source_type: "tombstone",
    },
    labels: {
      account_id: "Broadcaster account ID",
      channel_id: "Chat ID",
      broadcast_id: "Video ID",
      message_id: "Deleted message ID",
      source_type: "Provider signal",
    },
    presets: [
      {
        placement: { root: "youtube", group: "moderation" },
        key: "youtube:stream3.youtube.message_deleted",
        event: "stream3.youtube.message_deleted",
        source: "youtube",
        platform: "youtube",
        label: "YouTube message deleted",
      },
    ],
  }),
});
