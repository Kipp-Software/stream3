import * as Schema from "effect/Schema";
import { youtubeEventCommonFields } from "./youtube-support-events";
export const youtubeJewelsGiftedEvent = "stream3.youtube.jewels_gifted";
export const YoutubeGiftObservationKindSchema = Schema.Literals([
  "initial",
  "update",
  "history-or-update",
]);
export type YoutubeGiftObservationKind =
  typeof YoutubeGiftObservationKindSchema.Type;
const text = (maximum: number) =>
  Schema.String.check(Schema.isMaxLength(maximum));
const amount = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: 2147483647 }),
);
const component = (maximum: bigint) =>
  Schema.String.check(
    Schema.makeFilter(
      (value) =>
        value.length <= 14 &&
        /^-?(?:0|[1-9][0-9]*)$/.test(value) &&
        String(BigInt(value)) === value &&
        BigInt(value) >= -maximum &&
        BigInt(value) <= maximum,
    ),
  );
const seconds = component(315576000000n),
  nanos = component(999999999n);
const url = text(2000).check(
  Schema.makeFilter((value) => {
    if (
      new TextEncoder().encode(value).byteLength > 2000 ||
      /[\p{Cc}\p{Cf}]/u.test(value)
    )
      return false;
    if (value === "") return true;
    try {
      const parsed = new URL(value);
      return (
        parsed.protocol === "https:" && !parsed.username && !parsed.password
      );
    } catch {
      return false;
    }
  }),
);
const base = {
  ...youtubeEventCommonFields,
  providerType: Schema.Literal("giftEvent"),
  reported_amount_semantics: Schema.Literal("unspecified"),
  reported_jewels_amount: Schema.optional(amount),
  "gift.jewelsAmount": Schema.optional(amount),
  "gift.name": Schema.optional(text(2000)),
  "gift.url": Schema.optional(url),
  "gift.durationInSeconds": Schema.optional(seconds),
  "gift.durationInNanoSeconds": Schema.optional(nanos),
  "gift.hasVisualEffect": Schema.optional(Schema.Boolean),
  "gift.isCombo": Schema.optional(Schema.Boolean),
  "gift.comboCount": Schema.optional(amount),
  "gift.altText": Schema.optional(text(2000)),
  "gift.altTextLanguage": Schema.optional(text(100)),
};
const consistent = (value: {
  account_id: string;
  broadcaster_user_id: string;
  broadcastUserId: string;
  reported_jewels_amount?: number;
  "gift.jewelsAmount"?: number;
  "gift.isCombo"?: boolean;
  "gift.comboCount"?: number;
  "gift.durationInSeconds"?: string;
  "gift.durationInNanoSeconds"?: string;
}) => {
  if (
    value.account_id !== value.broadcaster_user_id ||
    value.account_id !== value.broadcastUserId ||
    value.reported_jewels_amount !== value["gift.jewelsAmount"]
  )
    return false;
  if (
    value["gift.isCombo"] !==
    (value["gift.comboCount"] === undefined
      ? undefined
      : value["gift.comboCount"] > 0)
  )
    return false;
  const secs = value["gift.durationInSeconds"],
    ns = value["gift.durationInNanoSeconds"];
  if ((secs === undefined) !== (ns === undefined)) return false;
  return (
    secs === undefined ||
    ns === undefined ||
    !(
      (BigInt(secs) > 0n && BigInt(ns) < 0n) ||
      (BigInt(secs) < 0n && BigInt(ns) > 0n)
    )
  );
};
export const YoutubeGiftBaseFieldsSchema = Schema.Struct(base).check(
  Schema.makeFilter(consistent),
);
const observedAt = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
export const YoutubeGiftFieldsSchema = Schema.Struct({
  ...base,
  observation_kind: YoutubeGiftObservationKindSchema,
  observed_at: observedAt,
}).check(Schema.makeFilter(consistent));
export type YoutubeGiftBaseFields = typeof YoutubeGiftBaseFieldsSchema.Type;
export type YoutubeGiftFields = typeof YoutubeGiftFieldsSchema.Type;
export function isYoutubeGiftEvent(
  event: string,
): event is typeof youtubeJewelsGiftedEvent {
  return event === youtubeJewelsGiftedEvent;
}
export function youtubeGiftMinimalExample(
  kind: YoutubeGiftObservationKind = "history-or-update",
): YoutubeGiftFields {
  return {
    account_id: "channel-owner",
    broadcaster_user_id: "channel-owner",
    broadcastUserId: "channel-owner",
    channel_id: "live-chat-example",
    messageId: "gift-example",
    publishedAt: "2026-10-25T16:00:00.000Z",
    providerType: "giftEvent",
    reported_amount_semantics: "unspecified",
    observation_kind: kind,
    observed_at: Date.parse("2026-10-25T16:00:01.000Z"),
  };
}
export function youtubeGiftExample(
  kind: YoutubeGiftObservationKind = "initial",
): YoutubeGiftFields {
  return {
    ...youtubeGiftMinimalExample(kind),
    broadcastId: "broadcast-example",
    "broadcast.id": "broadcast-example",
    userId: "viewer-channel",
    user: "Viewer",
    userType: "youtube",
    author_display_name: "Viewer",
    isChatSponsor: false,
    userIsSponsor: false,
    "gift.jewelsAmount": 10,
    reported_jewels_amount: 10,
    "gift.name": "Thumbs up",
    "gift.url":
      "https://www.gstatic.com/youtube/img/pdg/gift/assets/keep_it_up.png",
    "gift.durationInSeconds": "3",
    "gift.durationInNanoSeconds": "0",
    "gift.hasVisualEffect": false,
    "gift.isCombo": false,
    "gift.comboCount": 0,
    "gift.altText": "Thumbs up",
    "gift.altTextLanguage": "en_US",
  };
}
