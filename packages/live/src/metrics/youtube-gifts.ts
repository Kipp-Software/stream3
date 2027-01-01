import { createHash } from "node:crypto";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { count, eq, lt } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import {
  AutomationInputSchema,
  YoutubeGiftFieldsSchema,
  youtubeJewelsGiftedEvent,
  type PlatformEvent,
} from "@stream3/contracts";
import type { projectYoutubeGift } from "@stream3/providers/youtube-gift-events";
import {
  youtubeGiftObservations,
  youtubeGiftVersions,
} from "../event-schema.ts";
import { AutomationInputAdmissionError } from "../activity-journal.ts";

export const youtubeGiftLimits = {
  gifts: 4096,
  versions: 65536,
  retentionMs: 30 * 86400000,
} as const;
export type YoutubeGiftAdmission = {
  readonly projection: ReturnType<typeof projectYoutubeGift>;
  readonly workerStartedAt: number;
};
const digest = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const invalid = () =>
  new AutomationInputAdmissionError(
    "invalid",
    "YouTube gift requires consistent selected public identity and reported gift details.",
  );

/** Called only inside the metric transaction: proof, canonical counting and source staging commit together. */
export function observeYoutubeGift(
  db: EffectSQLiteNodeDatabase,
  event: PlatformEvent,
  admission: YoutubeGiftAdmission,
  now: number,
  checkCurrent: () => void,
) {
  return Effect.gen(function* () {
    const projection = admission.projection;
    try {
      if (
        event.sourceId !== "youtube" ||
        event.type !== "giftEvent" ||
        event.id !== projection.identity.messageId ||
        event.observedAt !== Date.parse(projection.identity.publishedAt) ||
        projection.fields.account_id !== projection.identity.accountId ||
        projection.fields.channel_id !== projection.identity.liveChatId ||
        projection.fields.messageId !== projection.identity.messageId ||
        projection.fields.publishedAt !== projection.identity.publishedAt ||
        projection.fields.userId !== projection.identity.authorId ||
        !Number.isSafeInteger(now) ||
        !Number.isSafeInteger(admission.workerStartedAt) ||
        now < 0 ||
        admission.workerStartedAt < 0 ||
        JSON.stringify(projection.payload) !== JSON.stringify(event.payload)
      )
        throw Error();
    } catch {
      throw invalid();
    }
    const identity = projection.identity;
    const publishedAt = Date.parse(identity.publishedAt);
    const giftId = digest([
      identity.accountId,
      identity.liveChatId,
      identity.messageId,
    ]);
    const fingerprint = digest(projection.payload);
    const versionId = `youtube-gift:${digest([giftId, fingerprint])}`;
    const previous = yield* db
      .select()
      .from(youtubeGiftObservations)
      .where(eq(youtubeGiftObservations.id, giftId))
      .get();
    const assertIdentity = (
      authorId: string | undefined | null,
      originalAt: number,
    ) => {
      if (
        originalAt !== publishedAt ||
        (authorId && identity.authorId && authorId !== identity.authorId)
      )
        throw new AutomationInputAdmissionError(
          "identity-conflict",
          "Retained YouTube gift identity does not match this observation.",
        );
    };
    if (previous) {
      if (
        previous.accountId !== identity.accountId ||
        previous.liveChatId !== identity.liveChatId ||
        previous.messageId !== identity.messageId
      )
        throw invalid();
      assertIdentity(previous.authorId, previous.publishedAt);
    }
    const seen = yield* db
      .select()
      .from(youtubeGiftVersions)
      .where(eq(youtubeGiftVersions.id, versionId))
      .get();
    if (seen) {
      if (
        seen.giftId !== giftId ||
        seen.fingerprint !== fingerprint ||
        seen.publishedAt !== publishedAt
      )
        throw invalid();
      return { duplicate: true, canonical: false } as const;
    }
    checkCurrent();
    if (publishedAt < now - youtubeGiftLimits.retentionMs) {
      throw new AutomationInputAdmissionError(
        "expired",
        "Unaccepted YouTube gift observation is outside the thirty-day admission window.",
      );
    }
    // Old originals cannot become fresh logical gifts after their proof expires.
    yield* db
      .delete(youtubeGiftVersions)
      .where(
        lt(
          youtubeGiftVersions.publishedAt,
          now - youtubeGiftLimits.retentionMs,
        ),
      );
    yield* db
      .delete(youtubeGiftObservations)
      .where(
        lt(
          youtubeGiftObservations.publishedAt,
          now - youtubeGiftLimits.retentionMs,
        ),
      );
    const gifts = (yield* db
      .select({ value: count() })
      .from(youtubeGiftObservations)
      .get())!.value;
    const versions = (yield* db
      .select({ value: count() })
      .from(youtubeGiftVersions)
      .get())!.value;
    if (
      (!previous && gifts >= youtubeGiftLimits.gifts) ||
      versions + 1 > youtubeGiftLimits.versions
    ) {
      throw new AutomationInputAdmissionError(
        "capacity",
        "YouTube gift observation capacity reached (4096 gifts / 65536 versions). Delivery remains held until ineligible proof expires; eligible observations are never evicted.",
      );
    }
    const canonical = !previous && publishedAt >= admission.workerStartedAt;
    if (!previous) {
      yield* db.insert(youtubeGiftObservations).values({
        id: giftId,
        accountId: identity.accountId,
        liveChatId: identity.liveChatId,
        messageId: identity.messageId,
        publishedAt,
        authorId: identity.authorId ?? null,
        canonical,
      });
    } else if (!previous.authorId && identity.authorId) {
      yield* db
        .update(youtubeGiftObservations)
        .set({ authorId: identity.authorId })
        .where(eq(youtubeGiftObservations.id, giftId));
    }
    yield* db
      .insert(youtubeGiftVersions)
      .values({ id: versionId, giftId, publishedAt, fingerprint });
    checkCurrent();
    const observationKind = previous
      ? "update"
      : canonical
        ? "initial"
        : "history-or-update";
    const fields = Schema.decodeUnknownSync(YoutubeGiftFieldsSchema)({
      ...projection.fields,
      observation_kind: observationKind,
      observed_at: now,
    });
    const sourceInput = Schema.decodeUnknownSync(AutomationInputSchema)({
      id: versionId,
      type: "event",
      source: "youtube",
      event: youtubeJewelsGiftedEvent,
      userId: identity.authorId ?? "",
      fields,
    });
    return {
      duplicate: false,
      canonical,
      observationKind,
      sourceInput,
    } as const;
  });
}
