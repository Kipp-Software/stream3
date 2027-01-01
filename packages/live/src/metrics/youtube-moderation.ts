import { createHash } from "node:crypto";
import * as Schema from "effect/Schema";
import {
  AutomationInputSchema,
  youtubeUserBannedEvent,
  youtubeUserTimedOutEvent,
  type PlatformEvent,
} from "@stream3/contracts";
import { type YoutubeModerationProjection } from "@stream3/providers/youtube-moderation-events";
import { AutomationInputAdmissionError } from "../activity-journal.ts";

export type YoutubeModerationAdmission = {
  readonly projection: YoutubeModerationProjection;
};
/** One immutable message owns source notification/counter admission, independently of chat cleanup. */
export function youtubeModerationInput(
  event: PlatformEvent,
  admission: YoutubeModerationAdmission,
) {
  try {
    const { fields, payload, eventType } = admission.projection;
    if (
      event.sourceId !== "youtube" ||
      event.type !== "userBannedEvent" ||
      event.id !== fields.messageId ||
      fields.eventId !== event.id ||
      event.observedAt !== Date.parse(fields.publishedAt) ||
      fields.providerType !== event.type ||
      eventType !==
        (fields.banType === "permanent"
          ? youtubeUserBannedEvent
          : youtubeUserTimedOutEvent) ||
      fields.account_id !== fields.broadcastUserId ||
      fields.account_id !== fields.broadcaster_user_id ||
      fields.channel_id !== payload.snippet.liveChatId ||
      payload.id !== event.id ||
      fields["targetUser.id"] !==
        payload.snippet.userBannedDetails.bannedUserDetails.channelId ||
      fields.broadcastId !== fields["broadcast.id"] ||
      JSON.stringify(payload) !== JSON.stringify(event.payload)
    )
      throw Error();
    return Schema.decodeUnknownSync(AutomationInputSchema)({
      id: `youtube-moderation:${createHash("sha256")
        .update(
          JSON.stringify([
            fields.account_id,
            fields.channel_id,
            fields.messageId,
            eventType,
          ]),
        )
        .digest("hex")}`,
      type: "event",
      source: "youtube",
      event: eventType,
      userId: fields["targetUser.id"],
      fields: structuredClone(fields),
    });
  } catch {
    throw new AutomationInputAdmissionError(
      "invalid",
      "YouTube moderation fields do not match the captured selected notification and target.",
    );
  }
}
