import { createHash } from "node:crypto";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { and, count, eq, lt } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import {
  AutomationInputSchema,
  providerInstantNanoseconds,
  youtubePollStartedEvent,
  youtubePollUpdatedEvent,
  youtubePollClosedEvent,
  type PlatformEvent,
  type AutomationInput,
  type YoutubePollObservation,
} from "@stream3/contracts";
import {
  youtubePollFields,
  youtubePollActivity,
  youtubePollSelectionEqual,
  type YoutubePollProjection,
} from "@stream3/providers/youtube-poll-events";
import type { YoutubePollDelivery } from "../accounts/event-authority.ts";
import { AutomationInputAdmissionError } from "../activity-journal.ts";
import { finishActivity } from "./events.ts";
import {
  youtubePollObservations,
  youtubePollDeliveries,
} from "../event-schema.ts";

export const youtubePollLimits = {
  polls: 4096,
  deliveries: 65536,
  retentionMs: 30 * 86400000,
} as const;
export type YoutubePollAdmission = {
  readonly delivery: YoutubePollDelivery;
  readonly workerStartedAt: number;
};
export type YoutubePollState = {
  readonly accountId: string;
  readonly liveChatId: string;
  readonly messageId: string;
  readonly publishedAt: string;
  readonly broadcastId?: string;
  readonly authorId?: string;
  readonly last: YoutubePollProjection;
  readonly confirmedActive: boolean;
  readonly started: boolean;
  readonly ended: boolean;
  readonly lastObservedAt: number;
};
const digest = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
function fail(
  reason: "invalid" | "identity-conflict" | "expired" | "capacity",
  message: string,
): never {
  throw new AutomationInputAdmissionError(reason, message);
}
function sameIdentity(
  projection: YoutubePollProjection,
  state: Pick<
    YoutubePollState,
    | "accountId"
    | "liveChatId"
    | "messageId"
    | "publishedAt"
    | "authorId"
    | "broadcastId"
  >,
) {
  const identity = projection.identity;
  return (
    identity.accountId === state.accountId &&
    identity.liveChatId === state.liveChatId &&
    identity.messageId === state.messageId &&
    providerInstantNanoseconds(identity.publishedAt) ===
      providerInstantNanoseconds(state.publishedAt) &&
    !(
      state.authorId &&
      identity.authorId &&
      state.authorId !== identity.authorId
    ) &&
    !(
      state.broadcastId &&
      projection.baseFields.broadcastId &&
      state.broadcastId !== projection.baseFields.broadcastId
    )
  );
}
/** The caller owns one event-journal transaction, including optional canonical metrics and all source intents. */
export function observeYoutubePoll(
  db: EffectSQLiteNodeDatabase,
  event: PlatformEvent,
  admission: YoutubePollAdmission,
  now: number,
  checkCurrent: () => void,
) {
  const captured = structuredClone({ event, admission });
  return Effect.gen(function* () {
    const { event, admission } = captured;
    const delivery = admission.delivery,
      projection = delivery.projection,
      identity = projection.identity;
    if (
      event.sourceId !== "youtube" ||
      event.type !== "pollEvent" ||
      event.id !== identity.messageId ||
      event.observedAt !== Date.parse(identity.publishedAt) ||
      projection.baseFields.account_id !== identity.accountId ||
      projection.baseFields.channel_id !== identity.liveChatId ||
      projection.baseFields.messageId !== identity.messageId ||
      JSON.stringify(projection.payload) !== JSON.stringify(event.payload) ||
      !delivery.id ||
      delivery.id.length > 512 ||
      !Number.isSafeInteger(delivery.observedAt) ||
      !Number.isSafeInteger(admission.workerStartedAt) ||
      admission.workerStartedAt < 0 ||
      delivery.observedAt < 0
    )
      fail(
        "invalid",
        "Poll delivery does not match its captured account, selected resource, publication or observation identity.",
      );
    const pollId = digest([
      identity.accountId,
      identity.liveChatId,
      identity.messageId,
    ]);
    const deliveryId = digest([pollId, delivery.id]);
    const fingerprint = digest([
      projection.payload,
      delivery.observedAt,
      delivery.continuity,
      delivery.provenance,
      admission.workerStartedAt,
      projection.baseFields.broadcastId,
    ]);
    const accepted = yield* db
      .select()
      .from(youtubePollDeliveries)
      .where(eq(youtubePollDeliveries.id, deliveryId))
      .get();
    if (accepted) {
      if (accepted.fingerprint !== fingerprint)
        fail(
          "identity-conflict",
          "An accepted poll observation identity cannot be reused for different selected facts.",
        );
      return { duplicate: true, sourceInput: undefined, canonical: undefined };
    }
    const retained = yield* db
      .select()
      .from(youtubePollObservations)
      .where(eq(youtubePollObservations.id, pollId))
      .get();
    checkCurrent();
    if (
      !Number.isSafeInteger(now) ||
      now < 0 ||
      delivery.observedAt > now + 30000 ||
      event.observedAt > delivery.observedAt + 30000
    )
      fail(
        "invalid",
        "Poll observation has an invalid or unsupported future clock.",
      );
    if (delivery.observedAt < now - youtubePollLimits.retentionMs)
      fail(
        "expired",
        "Unaccepted poll observation is outside the thirty-day delivery window.",
      );
    const previous = retained?.json;
    if (previous && !sameIdentity(projection, previous))
      fail(
        "identity-conflict",
        "Poll publication, author or resource identity changed under a retained logical poll ID.",
      );
    const fresh =
      providerInstantNanoseconds(identity.publishedAt) >=
        BigInt(admission.workerStartedAt) * 1000000n &&
      event.observedAt >= now - youtubePollLimits.retentionMs;
    const conflict = delivery.provenance === "conflicting-snapshot";
    const terminalRegression =
      previous?.ended === true && projection.status !== "closed";
    const currentSnapshot =
      !conflict &&
      (delivery.provenance === "active-snapshot" ||
        delivery.provenance === "message-and-snapshot");
    const changed =
      !previous || !youtubePollSelectionEqual(previous.last, projection);
    const continuity: YoutubePollObservation["continuity"] =
      conflict || terminalRegression ? "partial" : delivery.continuity;
    const observationKind: YoutubePollObservation["observation_kind"] =
      !previous && fresh && !conflict
        ? "initial"
        : continuity === "partial" ||
            terminalRegression ||
            (!fresh && !previous?.confirmedActive && !currentSnapshot)
          ? "history-or-update"
          : "update";
    let started = previous?.started ?? false,
      ended = previous?.ended ?? false;
    let canonicalKind: "begin" | "end" | undefined;
    if (
      !conflict &&
      !terminalRegression &&
      projection.status === "active" &&
      fresh &&
      !started &&
      !ended
    ) {
      canonicalKind = "begin";
      started = true;
    }
    if (
      !conflict &&
      projection.status === "closed" &&
      !ended &&
      (fresh || previous?.confirmedActive)
    ) {
      canonicalKind = "end";
      ended = true;
    }
    const eventType =
      projection.status === "closed" &&
      (!previous || previous.last.status !== "closed")
        ? youtubePollClosedEvent
        : canonicalKind === "begin"
          ? youtubePollStartedEvent
          : youtubePollUpdatedEvent;
    const fields = changed
      ? youtubePollFields(projection, eventType, {
          observation_kind:
            eventType === youtubePollStartedEvent ? "initial" : observationKind,
          continuity,
          provenance: delivery.provenance,
          observed_at: delivery.observedAt,
        })
      : undefined;
    const sourceInput: AutomationInput | undefined =
      fields === undefined
        ? undefined
        : Schema.decodeUnknownSync(AutomationInputSchema)({
            id: `youtube-poll:${digest([pollId, delivery.id, eventType])}`,
            type: "event",
            source: "youtube",
            event: eventType,
            userId: identity.authorId ?? "",
            fields,
          });
    const state: YoutubePollState = {
      ...identity,
      ...(previous?.authorId || identity.authorId
        ? { authorId: previous?.authorId ?? identity.authorId }
        : {}),
      ...(previous?.broadcastId || projection.baseFields.broadcastId
        ? {
            broadcastId:
              previous?.broadcastId ?? projection.baseFields.broadcastId,
          }
        : {}),
      last: projection,
      confirmedActive:
        (previous?.confirmedActive ?? false) ||
        (!conflict &&
          projection.status === "active" &&
          (fresh || currentSnapshot)),
      started,
      ended,
      lastObservedAt: Math.max(
        previous?.lastObservedAt ?? 0,
        delivery.observedAt,
      ),
    };
    // Closed logical proof expires only after its latest observation is no longer eligible.
    yield* db
      .delete(youtubePollObservations)
      .where(
        and(
          eq(youtubePollObservations.terminal, true),
          lt(
            youtubePollObservations.lastObservedAt,
            now - youtubePollLimits.retentionMs,
          ),
        ),
      )
      .run();
    yield* db
      .delete(youtubePollDeliveries)
      .where(
        lt(
          youtubePollDeliveries.observedAt,
          now - youtubePollLimits.retentionMs,
        ),
      )
      .run();
    if (
      !retained &&
      (yield* db.select({ n: count() }).from(youtubePollObservations).get())!
        .n >= youtubePollLimits.polls
    )
      fail(
        "capacity",
        "YouTube poll capacity reached (4096 retained logical polls). Active and eligible proof is not evicted; packet admission is paused.",
      );
    if (
      (yield* db.select({ n: count() }).from(youtubePollDeliveries).get())!.n >=
      youtubePollLimits.deliveries
    )
      fail(
        "capacity",
        "YouTube poll observation capacity reached (65536 retained deliveries). Admission is held until old observation proof expires.",
      );
    const terminal = ended || projection.status === "closed";
    yield* db
      .insert(youtubePollObservations)
      .values({
        id: pollId,
        terminal,
        lastObservedAt: state.lastObservedAt,
        json: state,
      })
      .onConflictDoUpdate({
        target: youtubePollObservations.id,
        set: { terminal, lastObservedAt: state.lastObservedAt, json: state },
      })
      .run();
    yield* db
      .insert(youtubePollDeliveries)
      .values({
        id: deliveryId,
        pollId,
        observedAt: delivery.observedAt,
        fingerprint,
      })
      .run();
    checkCurrent();
    const canonicalEvent =
      canonicalKind === undefined
        ? undefined
        : {
            ...event,
            id: `${identity.messageId}:${canonicalKind === "begin" ? "active" : "closed"}`,
            observedAt:
              canonicalKind === "begin"
                ? event.observedAt
                : delivery.observedAt,
          };
    return {
      duplicate: false,
      sourceInput,
      canonical:
        canonicalEvent === undefined || canonicalKind === undefined
          ? undefined
          : {
              event: canonicalEvent,
              activity: finishActivity(
                youtubePollActivity(projection, canonicalKind),
                canonicalEvent,
                "youtube",
              ),
            },
    };
  });
}
