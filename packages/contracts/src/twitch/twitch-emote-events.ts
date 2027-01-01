import * as Schema from "effect/Schema";
import {
  TwitchConnectionProfileSchema,
  twitchConnectionExample,
} from "./twitch-connection-events";
export const twitchEmoteEventNames = [
  "stream3.twitch.bttv.emote.added",
  "stream3.twitch.bttv.emote.removed",
  "stream3.twitch.7tv.emote.added",
  "stream3.twitch.7tv.emote.removed",
] as const;
export type TwitchEmoteEvent = (typeof twitchEmoteEventNames)[number];
export function isTwitchEmoteEvent(value: string): value is TwitchEmoteEvent {
  return twitchEmoteEventNames.some((event) => event === value);
}
const text = (max: number) =>
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(max));
export function isTwitchEmoteImageUrl(value: string) {
  if (
    value.length > 2000 ||
    Array.from(value).some(
      (char) => char.charCodeAt(0) <= 32 || char.charCodeAt(0) === 127,
    )
  )
    return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      ["cdn.betterttv.net", "cdn.7tv.app"].includes(url.hostname)
    );
  } catch {
    return false;
  }
}
export const TwitchEmoteChangeSchema = Schema.Struct({
  emote_provider: Schema.Literals(["bttv", "7tv"]),
  emote_id: text(100),
  emote: text(100),
  imageUrl: text(2000).check(Schema.makeFilter(isTwitchEmoteImageUrl)),
}).check(
  Schema.makeFilter(
    (value) =>
      isTwitchEmoteImageUrl(value.imageUrl) &&
      new URL(value.imageUrl).hostname ===
        (value.emote_provider === "bttv" ? "cdn.betterttv.net" : "cdn.7tv.app"),
  ),
);
export type TwitchEmoteChange = typeof TwitchEmoteChangeSchema.Type;
const fields = {
  ...TwitchEmoteChangeSchema.fields,
  account_id: text(100),
  broadcaster_user_id: text(100),
  observed_at: text(100),
};
export const TwitchEmoteFieldsSchema = TwitchConnectionProfileSchema.mapMembers(
  (members) => [
    Schema.Struct({ ...fields, ...members[0].fields }),
    Schema.Struct({ ...fields, ...members[1].fields }),
  ],
).check(
  Schema.makeFilter(
    (value) =>
      Schema.is(TwitchConnectionProfileSchema)(value) &&
      Schema.is(TwitchEmoteChangeSchema)(value) &&
      value.account_id === value.broadcaster_user_id &&
      value.account_id === value.broadcastUserId,
  ),
);
export type TwitchEmoteFields = typeof TwitchEmoteFieldsSchema.Type;
export const TwitchEmoteObservationHealthSchema = Schema.Struct({
  status: Schema.Literals(["connecting", "observing", "gap"]),
  reason: Schema.optional(text(2000)),
});
export const TwitchEmoteObservationsSchema = Schema.Struct({
  bttv: Schema.optional(TwitchEmoteObservationHealthSchema),
  "7tv": Schema.optional(TwitchEmoteObservationHealthSchema),
});
export type TwitchEmoteObservations = typeof TwitchEmoteObservationsSchema.Type;
export function twitchEmoteExample(event: TwitchEmoteEvent) {
  const bttv = event.includes(".bttv.");
  return {
    ...twitchConnectionExample,
    emote_provider: bttv ? "bttv" : "7tv",
    emote_id: bttv ? "554da1a289d53f2d12781907" : "62eb2d7cf9181963f72015da",
    emote: "ditto",
    imageUrl: bttv
      ? "https://cdn.betterttv.net/emote/554da1a289d53f2d12781907/3x"
      : "https://cdn.7tv.app/emote/62eb2d7cf9181963f72015da/4x.webp",
  } satisfies TwitchEmoteFields;
}
export const twitchEmoteLabels: Record<TwitchEmoteEvent, string> = {
  "stream3.twitch.bttv.emote.added": "Twitch · BetterTTV Emote Added",
  "stream3.twitch.bttv.emote.removed": "Twitch · BetterTTV Emote Removed",
  "stream3.twitch.7tv.emote.added": "Twitch · 7TV Emote Added",
  "stream3.twitch.7tv.emote.removed": "Twitch · 7TV Emote Removed",
};
