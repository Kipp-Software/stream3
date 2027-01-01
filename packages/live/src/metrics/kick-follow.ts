import { and, count, eq } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import * as Effect from "effect/Effect";
import type { Activity } from "@stream3/contracts";
import { kickFollowSeen } from "../event-schema.ts";
import { AutomationInputAdmissionError } from "../activity-journal.ts";

export const kickFollowUserLimit = 10000;
export const kickFollowAccountLimit = 32;
/** Called inside native admission, after receipt reconciliation and account checks. */
export function observeKickFollow(
  db: EffectSQLiteNodeDatabase,
  activity: Activity,
  accountId: string,
  epoch: string,
) {
  return Effect.gen(function* () {
    if (
      activity.type !== "follow" ||
      activity.channelId !== accountId ||
      activity.actor?.provider !== "kick"
    )
      throw new AutomationInputAdmissionError(
        "invalid",
        "Follow admission requires the captured Kick broadcaster and follower.",
      );
    const userId = activity.actor.userId;
    const previous = yield* db
      .select()
      .from(kickFollowSeen)
      .where(
        and(
          eq(kickFollowSeen.accountId, accountId),
          eq(kickFollowSeen.userId, userId),
        ),
      )
      .get();
    const first = previous?.epoch !== epoch;
    if (first) {
      const account = yield* db
        .select({ userId: kickFollowSeen.userId })
        .from(kickFollowSeen)
        .where(eq(kickFollowSeen.accountId, accountId))
        .get();
      if (!account) {
        const accounts = yield* db
          .selectDistinct({ accountId: kickFollowSeen.accountId })
          .from(kickFollowSeen)
          .limit(kickFollowAccountLimit);
        if (accounts.length >= kickFollowAccountLimit)
          throw new AutomationInputAdmissionError(
            "capacity",
            "Kick follow tracking reached 32 accounts for this Live lifetime. Restart Live to start a new follow lifetime, then retry the held event.",
          );
      }
      if (
        ((yield* db.select({ n: count() }).from(kickFollowSeen).get())?.n ??
          0) >= kickFollowUserLimit
      )
        throw new AutomationInputAdmissionError(
          "capacity",
          "Kick follow tracking reached 10,000 identities for this Live lifetime. Restart Live to start a new follow lifetime, then retry the held event.",
        );
      yield* db
        .insert(kickFollowSeen)
        .values({ accountId, userId, epoch })
        .onConflictDoUpdate({
          target: [kickFollowSeen.accountId, kickFollowSeen.userId],
          set: { epoch },
        })
        .run();
    }
    return {
      ...activity,
      fields: { ...activity.fields, follow_first_in_run: first },
    };
  });
}
