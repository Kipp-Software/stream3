import * as Schema from "effect/Schema";
import {
  YoutubeModerationIdentitySchema,
  YoutubeGiftBaseFieldsSchema,
  type Activity,
  type YoutubeGiftBaseFields,
} from "@stream3/contracts";
import {
  YoutubeEventAuthorSchema,
  youtubeEventImageSchema,
  youtubeEventSnippetFields,
  youtubeEventAuthorId,
  youtubeEventFields,
  type YoutubeEventContext,
} from "./youtube-event-fields";
import { isProviderTimestamp } from "./provider-time";
const text = (maximum: number) =>
  Schema.String.check(Schema.isMaxLength(maximum));
const integer = (minimum: number, maximum: number) =>
  Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum, maximum }));
const amount = integer(0, 2147483647);
const giftFields = {
  giftName: Schema.optional(text(2000)),
  giftDuration: Schema.optional(Schema.Unknown),
  jewelsAmount: Schema.optional(amount),
  giftUrl: Schema.optional(
    Schema.Union([Schema.Literal(""), youtubeEventImageSchema]),
  ),
  altText: Schema.optional(text(2000)),
  language: Schema.optional(text(100)),
  hasVisualEffect: Schema.optional(Schema.Boolean),
  comboCount: Schema.optional(amount),
};
const wireSchema = Schema.Struct({
  id: YoutubeModerationIdentitySchema,
  snippet: Schema.Struct({
    ...youtubeEventSnippetFields,
    type: Schema.Literal("giftEvent"),
    giftDetails: Schema.Struct(giftFields),
  }),
  authorDetails: Schema.optional(YoutubeEventAuthorSchema),
});
const durationObject = Schema.Struct({
  seconds: Schema.optional(
    Schema.Union([
      Schema.String.check(Schema.isMaxLength(14)),
      Schema.Number.check(Schema.isInt(), Schema.isFinite()),
    ]),
  ),
  nanos: Schema.optional(integer(-999999999, 999999999)),
});
export class YoutubeGiftPayloadError extends Error {
  constructor() {
    super(
      "YouTube gift details are invalid or exceed the supported public identity, text, amount or duration bounds.",
    );
  }
}
export type YoutubeGiftDuration = {
  readonly seconds: string;
  readonly nanos: number;
};
/** Normalize the official ProtoJSON string and gRPC/reference component object exactly. */
export function normalizeYoutubeGiftDuration(
  value: unknown,
): YoutubeGiftDuration {
  try {
    let seconds: bigint, nanos: number;
    if (typeof value === "string") {
      if (value.length > 32) throw Error();
      const match = /^(-?)(0|[1-9][0-9]*)(?:\.([0-9]{1,9}))?s$/.exec(value);
      if (!match) throw Error();
      const sign = match[1] === "-" ? -1n : 1n;
      seconds = sign * BigInt(match[2]!);
      nanos = Number(sign * BigInt((match[3] ?? "").padEnd(9, "0")));
    } else {
      const object = Schema.decodeUnknownSync(durationObject)(value);
      const secs = object.seconds ?? "0";
      if (
        (typeof secs === "number" && !Number.isSafeInteger(secs)) ||
        (typeof secs === "string" && !/^-?(?:0|[1-9][0-9]*)$/.test(secs))
      )
        throw Error();
      seconds = BigInt(secs);
      nanos = object.nanos ?? 0;
    }
    if (
      seconds < -315576000000n ||
      seconds > 315576000000n ||
      (seconds > 0n && nanos < 0) ||
      (seconds < 0n && nanos > 0)
    )
      throw Error();
    return { seconds: String(seconds), nanos: nanos === 0 ? 0 : nanos };
  } catch {
    throw new YoutubeGiftPayloadError();
  }
}
function decode(value: unknown) {
  const selected = Schema.decodeUnknownSync(wireSchema)(value);
  if (!isProviderTimestamp(selected.snippet.publishedAt))
    throw new YoutubeGiftPayloadError();
  const { giftDuration, ...facts } = selected.snippet.giftDetails;
  const giftDetails = {
    ...facts,
    ...(giftDuration !== undefined
      ? { giftDuration: normalizeYoutubeGiftDuration(giftDuration) }
      : {}),
  };
  const payload = {
    ...selected,
    snippet: { ...selected.snippet, giftDetails },
  };
  return { payload, authorId: youtubeEventAuthorId(payload) };
}
export type YoutubeGiftSelectedPayload = ReturnType<typeof decode>["payload"];
export type YoutubeGiftActivity = Partial<Activity> & { type: "jewels" };
export type YoutubeGiftIdentity = {
  readonly accountId: string;
  readonly liveChatId: string;
  readonly messageId: string;
  readonly publishedAt: string;
  readonly authorId?: string;
};
export type YoutubeGiftProjection = {
  readonly payload: YoutubeGiftSelectedPayload;
  readonly fields: YoutubeGiftBaseFields;
  readonly activity: YoutubeGiftActivity;
  readonly identity: YoutubeGiftIdentity;
};
function activityFrom(
  selected: ReturnType<typeof decode>,
): YoutubeGiftActivity {
  const { payload, authorId } = selected,
    gift = payload.snippet.giftDetails;
  return {
    type: "jewels",
    detail:
      gift.jewelsAmount === undefined
        ? "Sent a gift"
        : `Sent ${gift.jewelsAmount} Jewels`,
    channelId: payload.snippet.liveChatId,
    resourceId: payload.id,
    actor:
      authorId !== undefined ? { provider: "youtube", userId: authorId } : null,
    ...(payload.authorDetails?.displayName !== undefined
      ? { name: payload.authorDetails.displayName }
      : {}),
    ...(gift.jewelsAmount !== undefined
      ? { quantity: gift.jewelsAmount, unit: "jewels" }
      : {}),
    ...(gift.giftName !== undefined ? { level: gift.giftName } : {}),
    fields: {
      ...(gift.giftUrl !== undefined ? { gift_url: gift.giftUrl } : {}),
      ...(gift.comboCount !== undefined
        ? { combo_count: gift.comboCount }
        : {}),
    },
  };
}
export function projectYoutubeGiftActivity(
  payload: unknown,
): YoutubeGiftActivity {
  try {
    return activityFrom(decode(payload));
  } catch {
    throw new YoutubeGiftPayloadError();
  }
}
export function projectYoutubeGift(
  value: unknown,
  context: YoutubeEventContext,
): YoutubeGiftProjection {
  try {
    const selected = decode(value),
      { payload, authorId } = selected,
      gift = payload.snippet.giftDetails;
    const fields = Schema.decodeUnknownSync(YoutubeGiftBaseFieldsSchema)({
      ...youtubeEventFields(payload, context),
      providerType: "giftEvent",
      reported_amount_semantics: "unspecified",
      ...(gift.jewelsAmount !== undefined
        ? {
            "gift.jewelsAmount": gift.jewelsAmount,
            reported_jewels_amount: gift.jewelsAmount,
          }
        : {}),
      ...(gift.giftName !== undefined ? { "gift.name": gift.giftName } : {}),
      ...(gift.giftUrl !== undefined ? { "gift.url": gift.giftUrl } : {}),
      ...(gift.giftDuration !== undefined
        ? {
            "gift.durationInSeconds": gift.giftDuration.seconds,
            "gift.durationInNanoSeconds": String(gift.giftDuration.nanos),
          }
        : {}),
      ...(gift.hasVisualEffect !== undefined
        ? { "gift.hasVisualEffect": gift.hasVisualEffect }
        : {}),
      ...(gift.comboCount !== undefined
        ? {
            "gift.comboCount": gift.comboCount,
            "gift.isCombo": gift.comboCount > 0,
          }
        : {}),
      ...(gift.altText !== undefined ? { "gift.altText": gift.altText } : {}),
      ...(gift.language !== undefined
        ? { "gift.altTextLanguage": gift.language }
        : {}),
    });
    return {
      payload,
      fields,
      activity: activityFrom(selected),
      identity: {
        accountId: context.accountId,
        liveChatId: context.liveChatId,
        messageId: payload.id,
        publishedAt: payload.snippet.publishedAt,
        ...(authorId !== undefined ? { authorId } : {}),
      },
    };
  } catch {
    throw new YoutubeGiftPayloadError();
  }
}
