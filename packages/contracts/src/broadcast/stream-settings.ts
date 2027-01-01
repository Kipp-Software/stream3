import { tagListError } from "./stream-tags";
import { twitchTagError } from "../twitch/twitch-tags";
import {
  youtubeMetadataError,
  youtubeTagsError,
} from "../youtube/youtube-metadata";
import * as Schema from "effect/Schema";

export const twitchContentLabels = {
  DebatedSocialIssuesAndPolitics: "Politics and sensitive social issues",
  DrugsIntoxication: "Drugs, intoxication, or tobacco",
  SexualThemes: "Sexual themes",
  ViolentGraphic: "Violent or graphic content",
  Gambling: "Gambling",
  ProfanityVulgarity: "Significant profanity or vulgarity",
} as const;
const text = Schema.String;
const common = {
  title: text,
  categoryId: text,
  categoryName: text,
  tags: Schema.Array(text),
};
export const StreamSettingsSchema = Schema.Union([
  Schema.Struct({
    ...common,
    provider: Schema.Literal("twitch"),
    language: text,
    branded: Schema.Boolean,
    contentLabels: Schema.Array(text),
  }),
  Schema.Struct({
    ...common,
    provider: Schema.Literal("youtube"),
    videoId: text,
    description: text,
    language: text,
    privacy: Schema.Literals(["public", "unlisted", "private"]),
    madeForKids: Schema.Boolean,
    embeddable: Schema.Boolean,
  }),
  Schema.Struct({
    ...common,
    provider: Schema.Literal("kick"),
    language: text,
    mature: Schema.Boolean,
  }),
]);
export type StreamSettings = Schema.Schema.Type<typeof StreamSettingsSchema>;
export const titleLimits = { twitch: 140, youtube: 100, kick: 140 } as const;
export function streamSettingsError(value: StreamSettings): string | undefined {
  const limit = titleLimits[value.provider];
  if (!value.title.trim() || Array.from(value.title).length > limit)
    return `Enter a title of 1–${limit} characters.`;
  if (value.categoryId && !/^[1-9]\d*$/.test(value.categoryId))
    return "Choose a valid category.";
  if (value.provider === "youtube") {
    if (!value.videoId || !value.categoryId)
      return "Choose an active YouTube broadcast.";
    const metadataError = youtubeMetadataError(value);
    if (metadataError) return metadataError;
    const tagsError = youtubeTagsError(value.tags);
    if (tagsError) return tagsError;
    if (
      value.language &&
      !/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(value.language)
    )
      return "Enter a language code such as en or en-US.";
  } else {
    const error = tagListError(value.tags);
    if (error) return error;
    if (value.tags.length > 10) return "Use up to 10 tags.";
    if (value.provider === "twitch") {
      if (!/^(?:[a-z]{2}|other)$/.test(value.language))
        return "Enter a two-letter language code, or other.";
      if (value.tags.some((tag) => twitchTagError(tag) !== undefined))
        return "Twitch tags use up to 25 letters or numbers without spaces.";
    }
  }
}
