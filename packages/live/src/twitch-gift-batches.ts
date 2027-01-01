import * as Schema from "effect/Schema";
import * as Effect from "effect/Effect";
import { and, asc, count, eq, lte, sql } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import {
  TwitchGiftBatchInputFieldsSchema,
  AutomationInputSchema,
  TwitchGiftBatchRecipientsSchema,
  type TwitchGiftBatchRecipients,
  type AutomationInput,
} from "@stream3/contracts";
import {
  twitchGiftBatches,
  twitchGiftBatchRecipients,
} from "./event-schema.ts";

export const twitchGiftBatchLimit = 4096;
export const twitchGiftBatchMaxAge = 24 * 60 * 60 * 1000;
export const twitchGiftBatchRecipientLimits = {
  batches: 1024,
  perBatch: 100,
  recipients: 10000,
} as const;
const giftEvents = new Set([
  "channel.chat.notification.community_sub_gift",
  "channel.chat.notification.shared_chat_community_sub_gift",
  "channel.chat.notification.sub_gift",
  "channel.chat.notification.shared_chat_sub_gift",
]);
/** Called only after original receipt reconciliation, inside its owning transaction. */
export function observeTwitchGiftBatch(
  orm: EffectSQLiteNodeDatabase,
  input: AutomationInput,
  now: number,
) {
  return Effect.gen(function* () {
    if (!giftEvents.has(input.event ?? "")) return input;
    const fields = Schema.decodeUnknownSync(TwitchGiftBatchInputFieldsSchema)(
      input.fields,
    );
    if (
      input.event !==
        `channel.chat.notification.${fields.details.notice_type}` ||
      "gift_batch_status" in input.fields ||
      "subBombCount" in input.fields ||
      "gift_batch_recipients_status" in input.fields ||
      "giftBatchRecipients" in input.fields
    )
      throw Error(
        "Gift batch input does not match its selected provider facts.",
      );
    const shared = fields.details.notice_type.startsWith("shared_chat_");
    const origin = shared
      ? fields.source_broadcaster_user_id
      : fields.account_id;
    if (!origin) throw Error("Shared gift batch origin is missing.");
    const receiver = fields.account_id;
    const anonymous = fields.chatter_is_anonymous;
    const actorId = anonymous ? null : fields.chatter_user_id;
    const details = fields.details;
    yield* orm
      .delete(twitchGiftBatches)
      .where(lte(twitchGiftBatches.received, now - twitchGiftBatchMaxAge));
    const pruneRecipients = () =>
      orm
        .delete(twitchGiftBatchRecipients)
        .where(sql`NOT EXISTS (
      SELECT 1 FROM twitch_gift_batches AS batch
      WHERE batch.receiver = ${twitchGiftBatchRecipients.receiver}
      AND batch.origin = ${twitchGiftBatchRecipients.origin}
      AND batch."batchId" = ${twitchGiftBatchRecipients.batchId}
    )`)
        .run();
    yield* pruneRecipients();
    const key = (batchId: string) =>
      and(
        eq(twitchGiftBatches.receiver, receiver),
        eq(twitchGiftBatches.origin, origin),
        eq(twitchGiftBatches.batchId, batchId),
      );
    const consistent = (batch: typeof twitchGiftBatches.$inferSelect) =>
      batch.tier === details.sub_tier &&
      batch.anonymous === anonymous &&
      batch.actorId === actorId;
    switch (details.notice_type) {
      case "community_sub_gift":
      case "shared_chat_community_sub_gift": {
        const prior = yield* orm
          .select()
          .from(twitchGiftBatches)
          .where(key(details.id))
          .get();
        if (prior) {
          if (!consistent(prior) || prior.total !== details.total)
            yield* orm
              .update(twitchGiftBatches)
              .set({ conflicted: true })
              .where(key(details.id));
          return input;
        }
        const size =
          (yield* orm.select({ count: count() }).from(twitchGiftBatches).get())
            ?.count ?? 0;
        if (size >= twitchGiftBatchLimit) {
          const oldest = yield* orm
            .select()
            .from(twitchGiftBatches)
            .orderBy(
              asc(twitchGiftBatches.received),
              asc(twitchGiftBatches.receiver),
              asc(twitchGiftBatches.origin),
              asc(twitchGiftBatches.batchId),
            )
            .limit(size - twitchGiftBatchLimit + 1);
          for (const batch of oldest)
            yield* orm
              .delete(twitchGiftBatches)
              .where(
                and(
                  eq(twitchGiftBatches.receiver, batch.receiver),
                  eq(twitchGiftBatches.origin, batch.origin),
                  eq(twitchGiftBatches.batchId, batch.batchId),
                ),
              );
          yield* pruneRecipients();
        }
        yield* orm.insert(twitchGiftBatches).values({
          receiver,
          origin,
          batchId: details.id,
          total: details.total,
          tier: details.sub_tier,
          actorId,
          anonymous,
          received: now,
          conflicted: false,
        });
        return input;
      }
      case "sub_gift":
      case "shared_chat_sub_gift": {
        const batch = details.community_gift_id
          ? yield* orm
              .select()
              .from(twitchGiftBatches)
              .where(key(details.community_gift_id))
              .get()
          : undefined;
        const matched = batch && !batch.conflicted && consistent(batch);
        let recipientsFields: {
          gift_batch_recipients_status:
            | "complete"
            | "pending"
            | "unavailable"
            | "over-limit";
          giftBatchRecipients?: Array<TwitchGiftBatchRecipients[number]>;
        } = { gift_batch_recipients_status: "unavailable" };
        if (matched) {
          const recipientKey = and(
            eq(twitchGiftBatchRecipients.receiver, receiver),
            eq(twitchGiftBatchRecipients.origin, origin),
            eq(twitchGiftBatchRecipients.batchId, batch.batchId),
          );
          let state = yield* orm
            .select()
            .from(twitchGiftBatchRecipients)
            .where(recipientKey)
            .get();
          if (!state) {
            const tracked =
              (yield* orm
                .select({ n: count() })
                .from(twitchGiftBatchRecipients)
                .get())?.n ?? 0;
            if (tracked < twitchGiftBatchRecipientLimits.batches) {
              state = {
                receiver,
                origin,
                batchId: batch.batchId,
                recipients: [],
                overLimit:
                  batch.total > twitchGiftBatchRecipientLimits.perBatch,
                conflicted: false,
                completed: false,
              };
              yield* orm.insert(twitchGiftBatchRecipients).values(state).run();
            } else
              recipientsFields = { gift_batch_recipients_status: "over-limit" };
          }
          if (state) {
            Schema.decodeUnknownSync(TwitchGiftBatchRecipientsSchema)(
              state.recipients,
            );
          }
          if (state && !state.completed && !state.conflicted) {
            if (state.overLimit)
              recipientsFields = { gift_batch_recipients_status: "over-limit" };
            else {
              const recipient = {
                userId: details.recipient_user_id,
                userName: details.recipient_user_login,
                user: details.recipient_user_name,
              };
              const previous = state.recipients.find(
                (row) => row.userId === recipient.userId,
              );
              if (
                previous &&
                (previous.userName !== recipient.userName ||
                  previous.user !== recipient.user)
              ) {
                yield* orm
                  .update(twitchGiftBatchRecipients)
                  .set({ conflicted: true })
                  .where(recipientKey)
                  .run();
              } else {
                const usage =
                  (yield* orm
                    .select({
                      n: sql<number>`coalesce(sum(json_array_length(${twitchGiftBatchRecipients.recipients})),0)`.mapWith(
                        Number,
                      ),
                    })
                    .from(twitchGiftBatchRecipients)
                    .get())?.n ?? 0;
                const recipients = previous
                  ? [...state.recipients]
                  : [...state.recipients, recipient];
                const complete = recipients.length === batch.total && !previous;
                const candidate = {
                  ...input,
                  fields: {
                    ...input.fields,
                    gift_batch_status: "matched",
                    subBombCount: batch.total,
                    gift_batch_recipients_status: "complete",
                    giftBatchRecipients: recipients,
                  },
                };
                const overLimit =
                  (!previous &&
                    usage >= twitchGiftBatchRecipientLimits.recipients) ||
                  recipients.length > twitchGiftBatchRecipientLimits.perBatch ||
                  !Schema.is(AutomationInputSchema)(candidate);
                const conflicted = recipients.length > batch.total;
                yield* orm
                  .update(twitchGiftBatchRecipients)
                  .set({
                    recipients: overLimit ? [] : recipients,
                    overLimit,
                    conflicted,
                    completed: complete && !overLimit && !conflicted,
                  })
                  .where(recipientKey)
                  .run();
                recipientsFields = overLimit
                  ? { gift_batch_recipients_status: "over-limit" }
                  : conflicted
                    ? { gift_batch_recipients_status: "unavailable" }
                    : complete
                      ? {
                          gift_batch_recipients_status: "complete",
                          giftBatchRecipients: recipients,
                        }
                      : { gift_batch_recipients_status: "pending" };
              }
            }
          }
        }
        return {
          ...input,
          fields: {
            ...input.fields,
            gift_batch_status:
              details.community_gift_id === null
                ? "not-associated"
                : matched
                  ? "matched"
                  : "unavailable",
            ...(matched ? { subBombCount: batch.total } : {}),
            ...recipientsFields,
          },
        };
      }
    }
  });
}
