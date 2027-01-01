import * as Schema from "effect/Schema";
import { AutomationRuntimeTextSchema } from "../automation/automation-value";

export const twitchIrcMetadataGraceMs = 250;
export const twitchIrcMetadataRecordLimit = 1024;

const id = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(512),
  Schema.makeFilter((value) => {
    for (const character of value)
      if (character < " " || character === "\u007f") return false;
    return true;
  }),
);
const count = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
const coordinates = {
  receivingChannelId: id,
  messageId: id,
  sourceChannelId: Schema.optional(id),
  sourceMessageId: Schema.optional(id),
  actorId: Schema.optional(id),
};
const originValid = (value: {
  receivingChannelId: string;
  sourceChannelId?: string;
  sourceMessageId?: string;
}) =>
  (value.sourceChannelId === undefined) ===
    (value.sourceMessageId === undefined) &&
  (value.sourceChannelId === undefined ||
    value.sourceChannelId !== value.receivingChannelId);
const watch = {
  kind: Schema.Literal("watch-streak"),
  ...coordinates,
  watchStreak: count,
};
const gift = {
  kind: Schema.Literal("sub-gift"),
  ...coordinates,
  recipientId: id,
  tier: Schema.Literals(["1000", "2000", "3000"]),
};
const resub = {
  kind: Schema.Literal("resub"),
  ...coordinates,
  actorId: id,
  tier: gift.tier,
  cumulativeMonths: count,
};
const chat = {
  kind: Schema.Literal("chat"),
  ...coordinates,
  actorId: id,
  messageText: AutomationRuntimeTextSchema,
};
export const TwitchIrcMetadataTargetSchema = Schema.Union([
  Schema.Struct({ ...watch, accountId: id }),
  Schema.Struct({ ...gift, accountId: id }),
  Schema.Struct({
    ...resub,
    accountId: id,
    isPrime: Schema.optional(Schema.Boolean),
  }),
  Schema.Struct({ ...chat, accountId: id }),
]).check(
  Schema.makeFilter(
    (value) =>
      value.accountId === value.receivingChannelId &&
      originValid(value) &&
      (value.kind !== "resub" || !value.isPrime || value.tier === "1000"),
  ),
);
export type TwitchIrcMetadataTarget = typeof TwitchIrcMetadataTargetSchema.Type;
export const TwitchIrcMetadataNoticeSchema = Schema.Union([
  Schema.Struct({ ...watch, watchStreakId: id }),
  Schema.Struct({ ...gift, recipientMonths: count }),
  Schema.Struct({ ...resub, isPrime: Schema.Boolean }),
  Schema.Struct({
    ...chat,
    firstMessage: Schema.optional(Schema.Boolean),
    isAction: Schema.Boolean,
  }),
]).check(
  Schema.makeFilter(
    (value) =>
      originValid(value) &&
      (value.kind !== "resub" || !value.isPrime || value.tier === "1000"),
  ),
);
export type TwitchIrcMetadataNotice = typeof TwitchIrcMetadataNoticeSchema.Type;
export const TwitchIrcMetadataSnapshotSchema = Schema.Union([
  Schema.Struct({ status: Schema.Literal("unavailable") }),
  Schema.Struct({
    status: Schema.Literal("matched"),
    notice: TwitchIrcMetadataNoticeSchema,
  }),
]);
export type TwitchIrcMetadataSnapshot =
  typeof TwitchIrcMetadataSnapshotSchema.Type;
export type TwitchIrcMetadataCapture = (
  target: TwitchIrcMetadataTarget,
) => Promise<TwitchIrcMetadataSnapshot>;
export const TwitchIrcMetadataStatusSchema = Schema.Union([
  Schema.Struct({ status: Schema.Literal("disconnected") }),
  Schema.Struct({
    status: Schema.Literals(["inactive", "missing-permission", "connecting"]),
    accountId: id,
  }),
  Schema.Struct({
    status: Schema.Literal("ready"),
    accountId: id,
    entries: count.check(
      Schema.isLessThanOrEqualTo(twitchIrcMetadataRecordLimit),
    ),
  }),
  Schema.Struct({
    status: Schema.Literal("degraded"),
    accountId: id,
    entries: count.check(
      Schema.isLessThanOrEqualTo(twitchIrcMetadataRecordLimit),
    ),
    diagnostic: Schema.optional(
      Schema.Struct({
        phase: Schema.Literals([
          "connect",
          "tls",
          "registration",
          "receive",
          "close",
        ]),
        code: Schema.String.check(Schema.isMaxLength(64)),
        retryAt: Schema.optional(Schema.Number),
      }),
    ),
    reason: Schema.Literals([
      "authentication",
      "connection",
      "protocol",
      "capacity",
      "login-unavailable",
    ]),
  }),
]);
export type TwitchIrcMetadataStatus = typeof TwitchIrcMetadataStatusSchema.Type;
export function isSelectedIrcMetadataEvent(event: string): boolean {
  return (
    event === "channel.chat.notification.watch_streak" ||
    event === "channel.chat.notification.sub_gift" ||
    event === "channel.chat.notification.shared_chat_sub_gift" ||
    event === "channel.chat.notification.resub" ||
    event === "channel.chat.notification.shared_chat_resub" ||
    event === "stream3.twitch.chat.message"
  );
}

/** Exact transport identity plus every independently supplied selected fact. */
export function matchesTwitchIrcMetadata(
  target: TwitchIrcMetadataTarget,
  notice: TwitchIrcMetadataNotice,
): boolean {
  if (
    target.receivingChannelId !== notice.receivingChannelId ||
    target.messageId !== notice.messageId ||
    target.sourceChannelId !== notice.sourceChannelId ||
    target.sourceMessageId !== notice.sourceMessageId ||
    (target.actorId !== undefined && target.actorId !== notice.actorId)
  )
    return false;
  switch (target.kind) {
    case "watch-streak":
      return (
        notice.kind === "watch-streak" &&
        target.watchStreak === notice.watchStreak
      );
    case "sub-gift":
      return (
        notice.kind === "sub-gift" &&
        target.recipientId === notice.recipientId &&
        target.tier === notice.tier
      );
    case "resub":
      return (
        notice.kind === "resub" &&
        target.tier === notice.tier &&
        target.cumulativeMonths === notice.cumulativeMonths &&
        (target.isPrime === undefined || target.isPrime === notice.isPrime)
      );
    case "chat":
      return (
        notice.kind === "chat" &&
        target.actorId === notice.actorId &&
        target.messageText === notice.messageText
      );
  }
}
export const TwitchIrcMetadataFieldsSchema = Schema.Union([
  Schema.Struct({
    irc_metadata_status: Schema.Literal("unavailable"),
    watchStreakId: Schema.optional(Schema.Never),
    cumulativeMonths: Schema.optional(Schema.Never),
  }),
  Schema.Struct({
    irc_metadata_status: Schema.Literal("matched"),
    watchStreakId: id,
    cumulativeMonths: Schema.optional(Schema.Never),
  }),
  Schema.Struct({
    irc_metadata_status: Schema.Literal("matched"),
    cumulativeMonths: count,
    watchStreakId: Schema.optional(Schema.Never),
  }),
  Schema.Struct({
    irc_metadata_status: Schema.Literal("matched"),
    tier: Schema.Literals(["prime", "tier 1", "tier 2", "tier 3"]),
  }),
  Schema.Struct({
    irc_metadata_status: Schema.Literal("matched"),
    firstMessage: Schema.optional(Schema.Boolean),
    isAction: Schema.Boolean,
  }),
]);
export function twitchIrcMetadataFields(
  target: TwitchIrcMetadataTarget,
  snapshot: TwitchIrcMetadataSnapshot,
): Record<string, string | number | boolean> & {
  irc_metadata_status: "matched" | "unavailable";
} {
  const selected = Schema.decodeUnknownSync(TwitchIrcMetadataSnapshotSchema, {
    onExcessProperty: "error",
  })(snapshot);
  if (selected.status === "unavailable")
    return { irc_metadata_status: "unavailable" as const };
  if (!matchesTwitchIrcMetadata(target, selected.notice))
    throw Error("IRC metadata does not match the selected notification.");
  if (selected.notice.kind === "chat")
    return {
      irc_metadata_status: "matched",
      isAction: selected.notice.isAction,
      ...(selected.notice.firstMessage === undefined
        ? {}
        : { firstMessage: selected.notice.firstMessage }),
    };
  if (selected.notice.kind === "resub")
    return {
      irc_metadata_status: "matched",
      tier: selected.notice.isPrime
        ? "prime"
        : selected.notice.tier === "1000"
          ? "tier 1"
          : selected.notice.tier === "2000"
            ? "tier 2"
            : "tier 3",
    };
  return selected.notice.kind === "watch-streak"
    ? {
        irc_metadata_status: "matched" as const,
        watchStreakId: selected.notice.watchStreakId,
      }
    : {
        irc_metadata_status: "matched" as const,
        cumulativeMonths: selected.notice.recipientMonths,
      };
}

/** Derive only from the original selected EventSub facts; never from enrichment. */
export function twitchIrcMetadataTarget(
  fields: Readonly<Record<string, unknown>>,
): TwitchIrcMetadataTarget | undefined {
  if ("message_text" in fields && "message_id" in fields)
    return Schema.decodeUnknownSync(TwitchIrcMetadataTargetSchema)({
      kind: "chat",
      accountId: fields.account_id,
      receivingChannelId: fields.broadcaster_user_id,
      messageId: fields.message_id,
      actorId: fields.chatter_user_id,
      messageText: fields.message_text,
      ...(fields.source_broadcaster_user_id != null &&
      fields.source_message_id != null &&
      fields.source_broadcaster_user_id !== fields.broadcaster_user_id
        ? {
            sourceChannelId: fields.source_broadcaster_user_id,
            sourceMessageId: fields.source_message_id,
          }
        : {}),
    });
  const detail = fields.details;
  if (!detail || typeof detail !== "object") return undefined;
  const details = detail as Record<string, unknown>;
  const kind = details.notice_type;
  if (
    kind !== "watch_streak" &&
    kind !== "sub_gift" &&
    kind !== "shared_chat_sub_gift" &&
    kind !== "resub" &&
    kind !== "shared_chat_resub"
  )
    return undefined;
  if (
    kind.startsWith("shared_chat_") &&
    (fields.source_broadcaster_user_id == null ||
      fields.source_message_id == null)
  )
    return undefined;
  const target = {
    accountId: fields.account_id,
    receivingChannelId: fields.broadcaster_user_id,
    messageId: fields.message_id,
    ...(kind.startsWith("shared_chat_")
      ? {
          sourceChannelId: fields.source_broadcaster_user_id,
          sourceMessageId: fields.source_message_id,
        }
      : {}),
    ...(!fields.chatter_is_anonymous && fields.chatter_user_id != null
      ? { actorId: fields.chatter_user_id }
      : {}),
    ...(kind === "watch_streak"
      ? { kind: "watch-streak", watchStreak: details.streak_count }
      : kind === "resub" || kind === "shared_chat_resub"
        ? {
            kind: "resub",
            tier: details.sub_tier,
            cumulativeMonths: details.cumulative_months,
            ...(typeof details.is_prime === "boolean"
              ? { isPrime: details.is_prime }
              : {}),
          }
        : {
            kind: "sub-gift",
            recipientId: details.recipient_user_id,
            tier: details.sub_tier,
          }),
  };
  return Schema.decodeUnknownSync(TwitchIrcMetadataTargetSchema)(target);
}
