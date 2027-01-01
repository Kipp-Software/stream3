import * as Effect from "effect/Effect";
import { eq } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import type { Activity } from "@stream3/contracts";
import { twitchChannelMetadataState } from "../event-schema.ts";
import { AutomationInputAdmissionError } from "../activity-journal.ts";
export const observeTwitchChannelMetadata = (
  db: EffectSQLiteNodeDatabase,
  activity: Activity,
  accountId: string,
  epoch: string,
) =>
  Effect.gen(function* () {
    const fields = activity.fields ?? {};
    const {
      status: title,
      gameId: categoryId,
      gameName: categoryName,
      gameBoxArt: boxArt,
    } = fields;
    if (
      activity.type !== "channel_update" ||
      activity.channelId !== accountId ||
      !epoch ||
      typeof title !== "string" ||
      typeof categoryId !== "string" ||
      typeof categoryName !== "string" ||
      typeof boxArt !== "string"
    )
      throw new AutomationInputAdmissionError(
        "invalid",
        "Invalid captured Twitch channel metadata.",
      );
    const prior = yield* db
      .select()
      .from(twitchChannelMetadataState)
      .where(eq(twitchChannelMetadataState.id, 1))
      .get();
    const previous =
      prior?.accountId === accountId && prior.epoch === epoch
        ? prior
        : undefined;
    const row = {
      id: 1,
      accountId,
      epoch,
      title,
      categoryId,
      categoryName,
      boxArt,
    };
    yield* db
      .insert(twitchChannelMetadataState)
      .values(row)
      .onConflictDoUpdate({ target: twitchChannelMetadataState.id, set: row });
    return {
      ...activity,
      fields: {
        ...fields,
        ...(previous
          ? {
              streamUpdateObserved: true,
              oldStatus: previous.title,
              statusUpdate: previous.title !== title,
              oldGameId: previous.categoryId,
              oldGameName: previous.categoryName,
              oldGameBoxArt: previous.boxArt,
              gameUpdate: previous.categoryId !== categoryId,
            }
          : {}),
      },
    };
  });
