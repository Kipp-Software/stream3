import { createHash } from "node:crypto";
import * as Schema from "effect/Schema";
import {
  AutomationInputSchema,
  YoutubeSupportFieldsSchema,
  youtubeSuperChatEvent,
  youtubeSuperStickerEvent,
  type Activity,
  type PlatformEvent,
  type YoutubeSupportEventType,
  type YoutubeSupportFields,
} from "@stream3/contracts";
import { AutomationInputAdmissionError } from "../activity-journal.ts";

export type YoutubeSupportAdmission = {
  readonly eventType: YoutubeSupportEventType;
  readonly fields: YoutubeSupportFields;
};

/** The metric receipt owns both routes; this projection cannot append another activity or update canonical metrics. */
export function youtubeSupportInput(
  event: PlatformEvent,
  activity: Activity,
  admission: YoutubeSupportAdmission,
) {
  try {
    const fields = Schema.decodeUnknownSync(YoutubeSupportFieldsSchema, {
      onExcessProperty: "error",
    })(admission.fields);
    const chat = fields.providerType === "superChatEvent";
    if (
      event.sourceId !== "youtube" ||
      event.type !== fields.providerType ||
      event.id !== fields.messageId ||
      event.observedAt !== Date.parse(fields.publishedAt) ||
      admission.eventType !==
        (chat ? youtubeSuperChatEvent : youtubeSuperStickerEvent) ||
      activity.platform !== "youtube" ||
      activity.sourceId !== "youtube" ||
      activity.providerType !== event.type ||
      activity.type !== (chat ? "super_chat" : "super_sticker") ||
      activity.id !== JSON.stringify([event.sourceId, event.id]) ||
      activity.channelId !== fields.channel_id ||
      activity.resourceId !== fields.messageId ||
      activity.amount !== fields.amount_value ||
      activity.currency !== fields.currencyCode ||
      activity.actor?.userId !== fields.userId ||
      (activity.actor !== null && activity.actor?.provider !== "youtube")
    )
      throw Error();
    return Schema.decodeUnknownSync(AutomationInputSchema)({
      id: `youtube-support:${createHash("sha256")
        .update(
          JSON.stringify([
            fields.account_id,
            fields.channel_id,
            fields.messageId,
            admission.eventType,
          ]),
        )
        .digest("hex")}`,
      type: "event",
      source: "youtube",
      event: admission.eventType,
      userId: fields.userId ?? "",
      fields: structuredClone(fields),
    });
  } catch {
    throw new AutomationInputAdmissionError(
      "invalid",
      "YouTube support fields do not match the captured canonical event.",
    );
  }
}
