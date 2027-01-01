import * as Schema from "effect/Schema";
import type {
  AutomationPlatformOperation,
  AutomationPlatformResult,
} from "../automation/automation-platform";
export type TwitchTeamInfoOperation = Extract<
  AutomationPlatformOperation,
  { type: "team-info-get" }
>;
const text = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const nonempty = (max: number) => text(max).check(Schema.isMinLength(1));
export const TwitchTeamInfoWireRowSchema = Schema.Struct({
  broadcaster_id: nonempty(100).check(Schema.isPattern(/^[1-9][0-9]*$/)),
  broadcaster_login: nonempty(100),
  broadcaster_name: nonempty(200),
  id: nonempty(512),
  team_name: nonempty(200),
  team_display_name: nonempty(200),
  background_image_url: Schema.NullOr(text(2000)),
  banner: Schema.NullOr(text(2000)),
  created_at: nonempty(100),
  updated_at: nonempty(100),
  info: text(2000),
  thumbnail_url: text(2000),
});
const indexed = {
  teamId: nonempty(512),
  teamName: nonempty(200),
  teamDisplayName: nonempty(200),
  teamBackgroundUrl: Schema.NullOr(text(2000)),
  teamBannerUrl: Schema.NullOr(text(2000)),
};
const indices = Array.from({ length: 10 }, (_, i) => i);
export const TwitchTeamInfoResultSchema = Schema.Struct({
  teamCount: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 0, maximum: 10 }),
  ),
  _jsonTeamData: text(2000),
  teamId0: Schema.optional(indexed.teamId),
  teamName0: Schema.optional(indexed.teamName),
  teamDisplayName0: Schema.optional(indexed.teamDisplayName),
  teamBackgroundUrl0: Schema.optional(indexed.teamBackgroundUrl),
  teamBannerUrl0: Schema.optional(indexed.teamBannerUrl),
  teamId1: Schema.optional(indexed.teamId),
  teamName1: Schema.optional(indexed.teamName),
  teamDisplayName1: Schema.optional(indexed.teamDisplayName),
  teamBackgroundUrl1: Schema.optional(indexed.teamBackgroundUrl),
  teamBannerUrl1: Schema.optional(indexed.teamBannerUrl),
  teamId2: Schema.optional(indexed.teamId),
  teamName2: Schema.optional(indexed.teamName),
  teamDisplayName2: Schema.optional(indexed.teamDisplayName),
  teamBackgroundUrl2: Schema.optional(indexed.teamBackgroundUrl),
  teamBannerUrl2: Schema.optional(indexed.teamBannerUrl),
  teamId3: Schema.optional(indexed.teamId),
  teamName3: Schema.optional(indexed.teamName),
  teamDisplayName3: Schema.optional(indexed.teamDisplayName),
  teamBackgroundUrl3: Schema.optional(indexed.teamBackgroundUrl),
  teamBannerUrl3: Schema.optional(indexed.teamBannerUrl),
  teamId4: Schema.optional(indexed.teamId),
  teamName4: Schema.optional(indexed.teamName),
  teamDisplayName4: Schema.optional(indexed.teamDisplayName),
  teamBackgroundUrl4: Schema.optional(indexed.teamBackgroundUrl),
  teamBannerUrl4: Schema.optional(indexed.teamBannerUrl),
  teamId5: Schema.optional(indexed.teamId),
  teamName5: Schema.optional(indexed.teamName),
  teamDisplayName5: Schema.optional(indexed.teamDisplayName),
  teamBackgroundUrl5: Schema.optional(indexed.teamBackgroundUrl),
  teamBannerUrl5: Schema.optional(indexed.teamBannerUrl),
  teamId6: Schema.optional(indexed.teamId),
  teamName6: Schema.optional(indexed.teamName),
  teamDisplayName6: Schema.optional(indexed.teamDisplayName),
  teamBackgroundUrl6: Schema.optional(indexed.teamBackgroundUrl),
  teamBannerUrl6: Schema.optional(indexed.teamBannerUrl),
  teamId7: Schema.optional(indexed.teamId),
  teamName7: Schema.optional(indexed.teamName),
  teamDisplayName7: Schema.optional(indexed.teamDisplayName),
  teamBackgroundUrl7: Schema.optional(indexed.teamBackgroundUrl),
  teamBannerUrl7: Schema.optional(indexed.teamBannerUrl),
  teamId8: Schema.optional(indexed.teamId),
  teamName8: Schema.optional(indexed.teamName),
  teamDisplayName8: Schema.optional(indexed.teamDisplayName),
  teamBackgroundUrl8: Schema.optional(indexed.teamBackgroundUrl),
  teamBannerUrl8: Schema.optional(indexed.teamBannerUrl),
  teamId9: Schema.optional(indexed.teamId),
  teamName9: Schema.optional(indexed.teamName),
  teamDisplayName9: Schema.optional(indexed.teamDisplayName),
  teamBackgroundUrl9: Schema.optional(indexed.teamBackgroundUrl),
  teamBannerUrl9: Schema.optional(indexed.teamBannerUrl),
}).check(
  Schema.makeFilter((value) =>
    indices.every((index) =>
      Object.keys(indexed).every(
        (prefix) =>
          Object.hasOwn(value, `${prefix}${index}`) === index < value.teamCount,
      ),
    ),
  ),
);
export type TwitchTeamInfoResult = typeof TwitchTeamInfoResultSchema.Type;
export const twitchTeamInfoResultFields = [
  "teamCount",
  "_jsonTeamData",
  ...indices.flatMap((i) => Object.keys(indexed).map((key) => `${key}${i}`)),
];
// All indexed values are selected from the same serialized rows bounded to 2,000
// code units. Their combined serialized size is therefore at most 2,000 too.
// Capacity checks aggregate bytes and key counts, not this synthetic shape.
export const twitchTeamInfoResultCapacity: AutomationPlatformResult = {
  teamCount: 10,
  _jsonTeamData: "\u0000".repeat(2000),
  ...Object.fromEntries(
    indices.flatMap((i) =>
      Object.keys(indexed).map((key) => [
        `${key}${i}`,
        key === "teamId" && i === 0 ? "\u0000".repeat(2000) : "",
      ]),
    ),
  ),
};
const exampleRow = {
  broadcaster_id: "123",
  broadcaster_login: "alex",
  broadcaster_name: "Alex",
  id: "team-1",
  team_name: "creators",
  team_display_name: "Creators",
  background_image_url: null,
  banner: null,
  created_at: "2025-01-01T00:00:00Z",
  updated_at: "2025-01-01T00:00:00Z",
  info: "Creators together",
  thumbnail_url: "https://example.com/team.png",
};
export const twitchTeamInfoExample = {
  teamCount: 1,
  _jsonTeamData: JSON.stringify([exampleRow]),
  teamId0: exampleRow.id,
  teamName0: exampleRow.team_name,
  teamDisplayName0: exampleRow.team_display_name,
  teamBackgroundUrl0: null,
  teamBannerUrl0: null,
} satisfies TwitchTeamInfoResult;
