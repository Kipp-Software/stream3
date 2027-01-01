import { createHash } from "node:crypto";
import * as Schema from "effect/Schema";
import { AutomationInputSchema, type PlatformEvent } from "@stream3/contracts";
import {
  isYoutubeModeType,
  youtubeModeEvent,
  type YoutubeModeProjection,
} from "@stream3/providers/youtube-mode-events";
import { AutomationInputAdmissionError } from "../activity-journal.ts";

export type YoutubeModeAdmission = {
  readonly projection: YoutubeModeProjection;
};
/** The ordinary immutable message receipt owns one source notification; no lifecycle inference. */
export function youtubeModeInput(
  event: PlatformEvent,
  admission: YoutubeModeAdmission,
) {
  try {
    const { fields, payload, eventType } = admission.projection;
    if (
      event.sourceId !== "youtube" ||
      !isYoutubeModeType(event.type) ||
      fields.providerType !== event.type ||
      eventType !== youtubeModeEvent(event.type) ||
      event.id !== fields.messageId ||
      event.observedAt !== Date.parse(fields.publishedAt) ||
      fields.account_id !== fields.broadcastUserId ||
      fields.account_id !== fields.broadcaster_user_id ||
      fields.channel_id !== payload.snippet.liveChatId ||
      payload.id !== event.id ||
      fields.broadcastId !== fields["broadcast.id"] ||
      JSON.stringify(payload) !== JSON.stringify(event.payload)
    )
      throw Error();
    return Schema.decodeUnknownSync(AutomationInputSchema)({
      id: `youtube-mode:${createHash("sha256")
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
      userId: "",
      fields: structuredClone(fields),
    });
  } catch {
    throw new AutomationInputAdmissionError(
      "invalid",
      "YouTube sponsor-only fields do not match the captured selected notification.",
    );
  }
}
