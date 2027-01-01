import { createHash } from "node:crypto";
import * as Effect from "effect/Effect";
import { and, count, eq, like, lt } from "drizzle-orm";
import type { EffectSQLiteNodeDatabase } from "drizzle-orm/effect-sqlite-node";
import {
  metricReceipts,
  youtubeChatMessageReceiptPrefix,
} from "../event-schema.ts";
import * as Schema from "effect/Schema";
import {
  AutomationInputSchema,
  youtubeChatMessageEvent,
  type PlatformEvent,
} from "@stream3/contracts";
import {
  type YoutubeChatMessageProjection,
  type YoutubeChatMessageSelectedPayload,
} from "@stream3/providers/youtube-chat-message-events";
import { projectYoutubeObservedUser } from "@stream3/providers/youtube-presence";
import {
  AutomationInputAdmissionError,
  type YoutubeChatStage,
} from "../activity-journal.ts";
type YoutubeChatContext = {
  readonly accountId: string;
  readonly liveChatId: string;
  readonly broadcastId?: string;
};
export type YoutubeChatMessageAdmission = (
  | {
      readonly mode?: "message";
      readonly projection: YoutubeChatMessageProjection;
    }
  | {
      readonly mode: "history";
      readonly context: YoutubeChatContext;
      readonly payload: YoutubeChatMessageSelectedPayload;
    }
) & { readonly chat: YoutubeChatStage };
export function youtubeChatMessageContext(
  admission: YoutubeChatMessageAdmission,
): YoutubeChatContext {
  if (admission.mode === "history") return admission.context;
  const fields = admission.projection.fields;
  return {
    accountId: fields.account_id,
    liveChatId: fields.channel_id,
    ...(fields.broadcastId === undefined
      ? {}
      : { broadcastId: fields.broadcastId }),
  };
}
export const youtubeChatMessageLimits = {
  receipts: 100000,
  retentionMs: 30 * 86400000,
} as const;
/** The enclosing serialized transaction owns admission through insertion; no eligible proof is evicted. */
export function checkYoutubeChatMessageReceiptCapacity(
  db: EffectSQLiteNodeDatabase,
  now: number,
) {
  return Effect.gen(function* () {
    const owned = and(
      eq(metricReceipts.source, "youtube"),
      like(metricReceipts.fingerprint, `${youtubeChatMessageReceiptPrefix}%`),
    );
    yield* db
      .delete(metricReceipts)
      .where(
        and(
          owned,
          lt(
            metricReceipts.received,
            now - youtubeChatMessageLimits.retentionMs,
          ),
        ),
      )
      .run();
    const n = (yield* db
      .select({ n: count() })
      .from(metricReceipts)
      .where(owned)
      .get())!.n;
    if (n >= youtubeChatMessageLimits.receipts)
      throw new AutomationInputAdmissionError(
        "capacity",
        "YouTube raw message receipt capacity reached (100000 retained origins). Disable Message and Present Viewers consumers or wait for old proof to expire; eligible origins are not evicted.",
      );
  });
}
/** Message and history share one origin; only the demanded effects differ. */
export function validateYoutubeChatOrigin(
  event: PlatformEvent,
  admission: YoutubeChatMessageAdmission,
) {
  try {
    const context = youtubeChatMessageContext(admission);
    const payload =
      admission.mode === "history"
        ? admission.payload
        : admission.projection.payload;
    const user = projectYoutubeObservedUser(payload);
    const history = admission.chat.history?.user;
    if (
      event.test ||
      event.sourceId !== "youtube" ||
      event.type !== "textMessageEvent" ||
      payload.id !== event.id ||
      Date.parse(payload.snippet.publishedAt) !== event.observedAt ||
      payload.snippet.liveChatId !== context.liveChatId ||
      admission.chat.messageId !== event.id ||
      admission.chat.observedAt !== event.observedAt ||
      admission.chat.userId !== user?.id ||
      admission.chat.authority.provider !== "youtube" ||
      admission.chat.authority.accountId !== context.accountId ||
      admission.chat.authority.channelId !== context.liveChatId ||
      JSON.stringify(payload) !== JSON.stringify(event.payload) ||
      (history &&
        (!user ||
          history.platform !== user.platform ||
          history.id !== user.id ||
          history.name !== user.name ||
          history.role !== user.role ||
          history.isSponsor !== user.isSponsor))
    )
      throw Error();
  } catch {
    throw new AutomationInputAdmissionError(
      "invalid",
      "YouTube raw origin does not match its captured chat binding and observed sender facts.",
    );
  }
}
/** The raw message receipt owns source, optional command and counter effects atomically. */
export function youtubeChatMessageInput(
  event: PlatformEvent,
  admission: Exclude<YoutubeChatMessageAdmission, { mode: "history" }>,
) {
  try {
    const { fields, payload } = admission.projection;
    if (
      event.sourceId !== "youtube" ||
      event.type !== "textMessageEvent" ||
      fields.providerType !== event.type ||
      event.id !== fields.messageId ||
      event.observedAt !== Date.parse(fields.publishedAt) ||
      fields.account_id !== fields.broadcastUserId ||
      fields.account_id !== fields.broadcaster_user_id ||
      payload.id !== event.id ||
      payload.snippet.liveChatId !== fields.channel_id ||
      fields.broadcastId !== fields["broadcast.id"] ||
      admission.chat.messageId !== event.id ||
      admission.chat.observedAt !== event.observedAt ||
      admission.chat.userId !== fields.userId ||
      admission.chat.authority.provider !== "youtube" ||
      admission.chat.authority.accountId !== fields.account_id ||
      admission.chat.authority.channelId !== fields.channel_id ||
      JSON.stringify(payload) !== JSON.stringify(event.payload)
    )
      throw Error();
    return Schema.decodeUnknownSync(AutomationInputSchema)({
      id: `youtube-message:${createHash("sha256")
        .update(
          JSON.stringify([
            fields.account_id,
            fields.channel_id,
            fields.messageId,
          ]),
        )
        .digest("hex")}`,
      type: "event",
      source: "youtube",
      event: youtubeChatMessageEvent,
      userId: fields.userId ?? "",
      fields: structuredClone(fields),
    });
  } catch {
    throw new AutomationInputAdmissionError(
      "invalid",
      "YouTube message fields do not match the captured raw message and chat binding.",
    );
  }
}
