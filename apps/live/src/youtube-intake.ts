import * as Effect from "effect/Effect";
import type { PlatformEvent, AutomationInput } from "@stream3/contracts";
import * as Schema from "effect/Schema";
import { createHash } from "node:crypto";
import { RequestError } from "@stream3/workflows/errors";
import type { YoutubeAuthority } from "@stream3/live/accounts/event-authority";
import { AutomationInputAdmissionError } from "@stream3/live/activity-journal";
import type { Metrics } from "@stream3/live/metrics/service";
import { metricAdmissionError } from "./provider-intake.ts";
import type { MetricsError } from "@stream3/live/metrics/errors";
import type { MetricEventAdmission } from "@stream3/live/metrics/repository";
import { finishActivity } from "@stream3/live/metrics/events";
import {
  projectYoutubeModeration,
  isYoutubeModerationType,
} from "@stream3/providers/youtube-moderation-events";
import {
  projectYoutubeMode,
  isYoutubeModeType,
} from "@stream3/providers/youtube-mode-events";
import {
  projectYoutubeMembership,
  isYoutubeMembershipType,
} from "@stream3/providers/youtube-membership-events";
import {
  projectYoutubeSupport,
  isYoutubeSupportType,
} from "@stream3/providers/youtube-support-events";
import { projectYoutubeGift } from "@stream3/providers/youtube-gift-events";

export const youtubeIntakeError = (error: MetricsError) =>
  !error.admissionReason && error.retryable && !error.persistence
    ? new RequestError(error.message, 503)
    : metricAdmissionError(error);

export const youtubeTarget = ({
  display,
  videoId,
}: Pick<YoutubeAuthority, "display" | "videoId">) => ({
  kind: display === false ? ("monitored" as const) : ("selected" as const),
  broadcastId: videoId,
});

function project(
  event: PlatformEvent,
  authority: YoutubeAuthority,
  isCurrent: () => boolean,
) {
  const {
    accountId,
    liveChatId,
    videoId: broadcastId,
    workerStartedAt,
  } = authority;
  const binding = { accountId, liveChatId, broadcastId };
  const guard = { accountId, isCurrent, target: youtubeTarget(authority) };
  const capture = (
    payload: unknown,
    admission: MetricEventAdmission,
    display: "accepted" | "none" = "none",
  ) => ({
    event: { ...event, payload },
    admission,
    display,
  });
  const match = (id: string, publishedAt: string) => {
    if (id !== event.id || Date.parse(publishedAt) !== event.observedAt)
      throw new AutomationInputAdmissionError(
        "invalid",
        "YouTube event identity or original timestamp changed.",
      );
  };
  if (event.sourceId !== "youtube")
    throw new AutomationInputAdmissionError(
      "invalid",
      "YouTube support authority does not match the incoming event.",
    );
  // The journal compares the received payload with its captured poll projection
  // before acknowledging a replay. Keep the two observations independent.
  if (authority.kind === "youtubePoll")
    return capture(event.payload, {
      ...guard,
      kind: "youtubePoll",
      data: { delivery: authority.poll, workerStartedAt },
    });
  if (isYoutubeModerationType(event.type)) {
    const { cleanup, source } = projectYoutubeModeration(
      event.payload,
      binding,
    );
    match(cleanup.id, cleanup.snippet.publishedAt);
    return { cleanup: { ...event, payload: cleanup }, source, guard };
  }
  if (isYoutubeModeType(event.type)) {
    const projection = projectYoutubeMode(event.type, event.payload, binding);
    match(projection.fields.messageId, projection.fields.publishedAt);
    return capture(projection.payload, {
      ...guard,
      kind: "youtubeMode",
      data: { projection },
    });
  }
  if (isYoutubeMembershipType(event.type)) {
    const projection = projectYoutubeMembership(
      event.type,
      event.payload,
      binding,
    );
    match(projection.identity.messageId, projection.identity.publishedAt);
    const activity =
      projection.activity === undefined
        ? undefined
        : finishActivity(
            projection.activity,
            { ...event, payload: projection.payload },
            "youtube",
          );
    return capture(
      projection.payload,
      { ...guard, kind: "youtubeMembership", activity, data: { projection } },
      "accepted",
    );
  }
  if (event.type === "giftEvent") {
    const projection = projectYoutubeGift(event.payload, binding);
    match(projection.identity.messageId, projection.identity.publishedAt);
    const activity = finishActivity(
      projection.activity,
      { ...event, payload: projection.payload },
      "youtube",
    );
    return capture(projection.payload, {
      ...guard,
      kind: "youtubeGift",
      activity,
      data: { projection, workerStartedAt },
    });
  }
  if (!isYoutubeSupportType(event.type))
    throw new AutomationInputAdmissionError(
      "invalid",
      "YouTube support authority does not match the incoming event.",
    );
  const projection = projectYoutubeSupport(event.type, event.payload, binding);
  match(projection.fields.messageId, projection.fields.publishedAt);
  const activity = finishActivity(
    projection.activity,
    { ...event, payload: projection.payload },
    "youtube",
  );
  return capture(
    projection.payload,
    {
      ...guard,
      kind: "youtubeSupport",
      activity,
      data: { eventType: projection.eventType, fields: projection.fields },
    },
    "accepted",
  );
}

export function youtubeIntake({
  maintenance,
  guardedEvent,
  display,
}: {
  maintenance: () => boolean;
  guardedEvent: (typeof Metrics.Service)["guardedEvent"];
  display: (event: PlatformEvent) => void;
}) {
  return Effect.fn(function* (
    event: PlatformEvent,
    authority: YoutubeAuthority,
  ) {
    if (maintenance())
      return yield* Effect.fail(
        new RequestError("Live maintenance is in progress", 503),
      );
    const isCurrent = () => !maintenance() && authority.isCurrent();
    const canDisplay = () => authority.display !== false && isCurrent();
    const captured = yield* Effect.try({
      try: () => project(structuredClone(event), authority, isCurrent),
      catch: (error) =>
        error instanceof AutomationInputAdmissionError
          ? error
          : new AutomationInputAdmissionError(
              "invalid",
              "YouTube event requires consistent captured identity, timestamp and supported public fields.",
            ),
    });
    if ("cleanup" in captured) {
      // Idempotent moderation must clean displayed chat even when durable admission is held.
      if (
        canDisplay() &&
        event.observedAt >= 0 &&
        event.observedAt <= Date.now() + 30000
      )
        display(captured.cleanup);
      if (event.observedAt < authority.workerStartedAt) return true;
      if (captured.source.status === "invalid")
        return yield* Effect.fail(
          new AutomationInputAdmissionError(
            "invalid",
            captured.source.error.message,
          ),
        );
      const { projection } = captured.source;
      return yield* guardedEvent(
        { ...event, payload: projection.payload },
        { ...captured.guard, kind: "youtubeModeration", data: { projection } },
      ).pipe(Effect.mapError(youtubeIntakeError));
    }
    const accepted = yield* guardedEvent(
      captured.event,
      captured.admission,
    ).pipe(Effect.mapError(youtubeIntakeError));
    if (accepted && captured.display === "accepted" && canDisplay())
      display(captured.event);
    return accepted;
  });
}

// A tombstone identifies the original message. It carries neither the time of
// deletion nor the moderator. Never infer either from the original author.
const messageId = Schema.NonEmptyString.check(Schema.isMaxLength(1024));
const parseRemoval = Schema.decodeUnknownSync(
  Schema.Struct({
    id: messageId,
    snippet: Schema.Struct({
      type: Schema.Literals(["tombstone", "messageDeletedEvent"]),
      liveChatId: messageId,
      publishedAt: Schema.String,
      messageDeletedDetails: Schema.optional(
        Schema.Struct({ deletedMessageId: messageId }),
      ),
    }),
  }),
);
export function youtubeDeletionInput(
  event: PlatformEvent,
  authority: YoutubeAuthority,
): AutomationInput {
  const { id, snippet } = parseRemoval(event.payload);
  const message =
    snippet.type === "tombstone"
      ? id
      : snippet.messageDeletedDetails?.deletedMessageId;
  if (
    !message ||
    event.test ||
    event.sourceId !== "youtube" ||
    authority.kind !== "youtubeSupport" ||
    event.type !== snippet.type ||
    event.id !== id ||
    authority.liveChatId !== snippet.liveChatId ||
    Date.parse(snippet.publishedAt) !== event.observedAt
  )
    throw new AutomationInputAdmissionError(
      "invalid",
      "YouTube deletion does not match the captured chat or message.",
    );
  return {
    type: "event",
    source: "youtube",
    event: "stream3.youtube.message_deleted",
    userId: "",
    id:
      "youtube-removal:" +
      createHash("sha256")
        .update(JSON.stringify([authority.accountId, authority.liveChatId, id]))
        .digest("hex"),
    fields: {
      account_id: authority.accountId,
      channel_id: authority.liveChatId,
      broadcast_id: authority.videoId,
      message_id: message,
      source_type: snippet.type,
    },
  };
}
