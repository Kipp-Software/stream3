import * as Effect from "effect/Effect";
import { count, eq } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import type {
  PlatformEvent,
  TwitchConnectionProfile,
} from "@stream3/contracts";
import { providerInstantNanoseconds } from "@stream3/contracts";
import type { TwitchLatestSubscriberProjection } from "@stream3/providers/twitch-latest-subscriber";
import { twitchLatestSubscribers } from "../event-schema.ts";
import { AutomationInputAdmissionError } from "../activity-journal.ts";

export type TwitchLatestSubscriberAdmission = {
  readonly projection: TwitchLatestSubscriberProjection;
  readonly messageId: string;
  readonly messageTimestamp: string;
  readonly profile?: TwitchConnectionProfile;
};
const current = (isCurrent: () => boolean) => {
  if (!isCurrent())
    throw new AutomationInputAdmissionError(
      "superseded",
      "Twitch subscriber observation account or permission changed.",
    );
};
export function validateTwitchLatestSubscriber(
  event: PlatformEvent,
  admission: TwitchLatestSubscriberAdmission,
  accountId: string,
): void {
  const { projection, messageId, messageTimestamp } = admission;
  const observation = projection.observation;
  if (
    event.test ||
    event.sourceId !== "twitch" ||
    event.type !== "channel.subscribe" ||
    event.id !== messageId ||
    observation.messageId !== messageId ||
    observation.messageTimestamp !== messageTimestamp ||
    event.observedAt !== Date.parse(messageTimestamp) ||
    observation.accountId !== accountId ||
    projection.payload.broadcaster_user_id !== accountId ||
    JSON.stringify(event.payload) !== JSON.stringify(projection.payload) ||
    projection.payload.user_id !== observation.userId ||
    projection.payload.user_login !== observation.userLogin ||
    projection.payload.user_name !== observation.userName ||
    projection.payload.tier !== observation.tier ||
    projection.payload.is_gift !== observation.isGift
  )
    throw new AutomationInputAdmissionError(
      "invalid",
      "Twitch subscriber observation does not match its captured account or envelope.",
    );
}
export const readTwitchLatestSubscriber = (
  db: EffectSQLiteNodeDatabase,
  accountId: string,
  isCurrent: () => boolean = () => true,
) =>
  Effect.gen(function* () {
    current(isCurrent);
    const row = yield* db
      .select()
      .from(twitchLatestSubscribers)
      .where(eq(twitchLatestSubscribers.accountId, accountId))
      .get();
    current(isCurrent);
    return row ? Object.freeze({ ...row.json }) : undefined;
  });
/** Receipt reconciliation and final fencing belong to the enclosing metric transaction. */
export const observeTwitchLatestSubscriber = (
  db: EffectSQLiteNodeDatabase,
  event: PlatformEvent,
  admission: TwitchLatestSubscriberAdmission,
  accountId: string,
  isCurrent: () => boolean,
) =>
  Effect.gen(function* () {
    validateTwitchLatestSubscriber(event, admission, accountId);
    current(isCurrent);
    const next = admission.projection.observation;
    const previous = yield* readTwitchLatestSubscriber(
      db,
      accountId,
      isCurrent,
    );
    if (previous) {
      const difference =
        providerInstantNanoseconds(next.messageTimestamp) -
        providerInstantNanoseconds(previous.messageTimestamp);
      if (
        difference < 0n ||
        (difference === 0n && next.messageId <= previous.messageId)
      )
        return;
    } else if (
      ((yield* db.select({ n: count() }).from(twitchLatestSubscribers).get())
        ?.n ?? 0) >= 32
    ) {
      throw new AutomationInputAdmissionError(
        "capacity",
        "Latest subscriber history reached 32 Twitch accounts. Reconnect a previously observed account; existing observations are retained.",
      );
    }
    yield* db
      .insert(twitchLatestSubscribers)
      .values({ accountId, json: next })
      .onConflictDoUpdate({
        target: twitchLatestSubscribers.accountId,
        set: { json: next },
      });
    current(isCurrent);
  });
