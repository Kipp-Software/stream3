import * as Effect from "effect/Effect";
import { and, count, eq, lt } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import { randomUUID } from "node:crypto";
import type { Activity } from "@stream3/contracts";
import { hypeTrainObservations, hypeTrainGeneration } from "../event-schema.ts";
import { AutomationInputAdmissionError } from "../activity-journal.ts";
export const hypeTrainStatus = (
  db: EffectSQLiteNodeDatabase,
  accountId: string,
) =>
  Effect.gen(function* () {
    const row = yield* db
      .select()
      .from(hypeTrainGeneration)
      .where(eq(hypeTrainGeneration.id, 1))
      .get();
    const size = yield* db
      .select({ value: count() })
      .from(hypeTrainObservations)
      .where(eq(hypeTrainObservations.accountId, accountId))
      .get();
    return {
      accountId,
      retainedCount: size?.value ?? 0,
      limit: 1024 as const,
      generation: row?.generation ?? null,
      installationCount:
        (yield* db.select({ value: count() }).from(hypeTrainObservations).get())
          ?.value ?? 0,
    };
  });
export const resetHypeTrain = (
  db: EffectSQLiteNodeDatabase,
  accountId: string,
  expectedGeneration: string | null,
  isCurrent: () => boolean,
  scope: "account" | "all" = "account",
) =>
  Effect.gen(function* () {
    const status = yield* hypeTrainStatus(db, accountId);
    if (!isCurrent() || status.generation !== expectedGeneration)
      throw new AutomationInputAdmissionError(
        "superseded",
        "Hype Train observations changed. Refresh before resetting.",
      );
    if (scope === "all") yield* db.delete(hypeTrainObservations);
    else
      yield* db
        .delete(hypeTrainObservations)
        .where(eq(hypeTrainObservations.accountId, accountId));
    const generation = randomUUID();
    yield* db
      .insert(hypeTrainGeneration)
      .values({ id: 1, accountId, generation })
      .onConflictDoUpdate({
        target: hypeTrainGeneration.id,
        set: { accountId, generation },
      });
    if (!isCurrent())
      throw new AutomationInputAdmissionError(
        "superseded",
        "Twitch account changed before observation reset committed.",
      );
    return { reset: true as const, generation };
  });
export const observeHypeTrain = (
  db: EffectSQLiteNodeDatabase,
  activity: Activity,
  accountId: string,
  generation: string | null,
) =>
  Effect.gen(function* () {
    const status = yield* hypeTrainStatus(db, accountId);
    if (status.generation !== generation)
      throw new AutomationInputAdmissionError(
        "superseded",
        "Hype Train observations were reset during enrichment. Retry the held observation.",
      );
    const trainId = activity.fields?.id,
      level = activity.fields?.event_level;
    if (
      typeof trainId !== "string" ||
      typeof level !== "number" ||
      activity.channelId !== accountId ||
      !Number.isSafeInteger(level) ||
      level < 0
    )
      throw new AutomationInputAdmissionError(
        "invalid",
        "Invalid Hype Train observation identity.",
      );
    const where = and(
      eq(hypeTrainObservations.accountId, accountId),
      eq(hypeTrainObservations.trainId, trainId),
    );
    yield* db
      .delete(hypeTrainObservations)
      .where(
        and(
          eq(hypeTrainObservations.terminal, true),
          lt(hypeTrainObservations.retainedAt, Date.now() - 30 * 86400000),
        ),
      );
    const previous = yield* db
      .select()
      .from(hypeTrainObservations)
      .where(where)
      .get();
    if (
      !previous &&
      (yield* db.select({ value: count() }).from(hypeTrainObservations).get())!
        .value >= 1024
    )
      throw new AutomationInputAdmissionError(
        "invalid",
        "Hype Train observation capacity reached (1024). Reset retained observations in Twitch connection details; accepted history and receipts are preserved.",
      );
    const increased =
      activity.type === "hype_train_progress" &&
      previous !== undefined &&
      !previous.terminal &&
      level > previous.highWater;
    const row = {
      accountId,
      trainId,
      highWater: previous?.terminal
        ? previous.highWater
        : Math.max(previous?.highWater ?? level, level),
      terminal:
        previous?.terminal === true || activity.type === "hype_train_end",
      retainedAt: previous?.terminal ? previous.retainedAt : Date.now(),
    };
    yield* db
      .insert(hypeTrainObservations)
      .values(row)
      .onConflictDoUpdate({
        target: [
          hypeTrainObservations.accountId,
          hypeTrainObservations.trainId,
        ],
        set: row,
      });
    return {
      ...activity,
      fields: {
        ...activity.fields,
        ...(activity.type === "hype_train_progress" && !previous?.terminal
          ? {
              hypeTrainTransition: increased ? "level-up" : "update",
              ...(increased ? { prevLevel: previous.highWater } : {}),
            }
          : {}),
      },
    };
  });
