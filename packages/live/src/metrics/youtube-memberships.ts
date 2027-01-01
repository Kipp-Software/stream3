import { createHash } from "node:crypto";
import * as Schema from "effect/Schema";
import {
  AutomationInputSchema,
  type Activity,
  type PlatformEvent,
} from "@stream3/contracts";
import type { projectYoutubeMembership } from "@stream3/providers/youtube-membership-events";
import {
  youtubeMembershipEvent,
  isYoutubeMembershipType,
} from "@stream3/providers/youtube-membership-events";
import { AutomationInputAdmissionError } from "../activity-journal.ts";

export type YoutubeMembershipAdmission = {
  readonly projection: ReturnType<typeof projectYoutubeMembership>;
};
/** One selected provider body owns the canonical receipt and its distinct typed source route. */
export function youtubeMembershipInput(
  event: PlatformEvent,
  activity: Activity | undefined,
  admission: YoutubeMembershipAdmission,
) {
  try {
    const projection = admission.projection;
    const { fields, identity, activity: expected } = projection;
    if (
      event.sourceId !== "youtube" ||
      !isYoutubeMembershipType(event.type) ||
      projection.classification !== fields.classification ||
      fields.canonical_status !==
        (expected === undefined ? "unavailable" : "available") ||
      event.type !== fields.providerType ||
      projection.eventType !== youtubeMembershipEvent(event.type) ||
      event.id !== identity.messageId ||
      fields.messageId !== identity.messageId ||
      fields.publishedAt !== identity.publishedAt ||
      event.observedAt !== Date.parse(identity.publishedAt) ||
      fields.account_id !== identity.accountId ||
      fields.broadcastUserId !== identity.accountId ||
      fields.broadcaster_user_id !== identity.accountId ||
      fields.channel_id !== identity.liveChatId ||
      fields.userId !== identity.authorId ||
      fields.broadcastId !== fields["broadcast.id"] ||
      JSON.stringify(projection.payload) !== JSON.stringify(event.payload) ||
      (expected === undefined) !== (activity === undefined)
    )
      throw Error();
    if (expected && activity) {
      if (
        activity.platform !== "youtube" ||
        activity.sourceId !== "youtube" ||
        activity.providerType !== event.type ||
        activity.type !== expected.type ||
        activity.id !== JSON.stringify([event.sourceId, event.id]) ||
        activity.channelId !== identity.liveChatId ||
        activity.resourceId !== identity.messageId ||
        activity.actor?.userId !== identity.authorId ||
        (activity.actor !== null && activity.actor?.provider !== "youtube") ||
        activity.amount !== undefined ||
        activity.currency !== undefined
      )
        throw Error();
      for (const key of [
        "quantity",
        "unit",
        "level",
        "months",
        "message",
        "relatedEventId",
      ] as const)
        if (activity[key] !== expected[key]) throw Error();
    }
    return Schema.decodeUnknownSync(AutomationInputSchema)({
      id: `youtube-membership:${createHash("sha256")
        .update(
          JSON.stringify([
            identity.accountId,
            identity.liveChatId,
            identity.messageId,
            projection.eventType,
          ]),
        )
        .digest("hex")}`,
      type: "event",
      source: "youtube",
      event: projection.eventType,
      userId: identity.authorId ?? "",
      fields: structuredClone(fields),
    });
  } catch {
    throw new AutomationInputAdmissionError(
      "invalid",
      "YouTube membership fields do not match the captured selected event and canonical classification.",
    );
  }
}
