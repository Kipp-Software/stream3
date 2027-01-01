import * as Schema from "effect/Schema";
import {
  TwitchCommonUserFactsSchema,
  twitchCommonUserFactFields,
  twitchCommonUserFactLabels,
  twitchCommonUserFactsExample,
  twitchOptionalUserActivityFields,
  twitchUserActivityFieldsMatch,
} from "./twitch-common-user-facts";
import { AutomationRuntimeTextSchema } from "../automation/automation-value";
import {
  TwitchConnectionProfileSchema,
  twitchConnectionExample,
} from "./twitch-connection-events";
export const twitchWhisperEvent = "user.whisper.message" as const;
const text = (max: number) =>
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(max));
const tuple = {
  from_user_id: text(100),
  from_user_login: text(100),
  from_user_name: text(200),
  to_user_id: text(100),
  to_user_login: text(100),
  to_user_name: text(200),
  whisper_id: text(512),
};
export const TwitchWhisperWireSchema = Schema.Struct({
  ...tuple,
  whisper: Schema.Struct({ text: AutomationRuntimeTextSchema }),
});
export type TwitchWhisperWire = typeof TwitchWhisperWireSchema.Type;
export const twitchWhisperSelectedFields = {
  ...tuple,
  account_id: text(100),
  broadcaster_user_id: text(100),
  observed_at: text(100),
  whisperText: AutomationRuntimeTextSchema,
  user: text(200),
  userName: text(100),
  userId: text(100),
  userType: Schema.Literal("twitch"),
};
const baseWhisperFieldsSchema = TwitchConnectionProfileSchema.mapMembers(
  (members) => [
    Schema.Struct({
      ...twitchWhisperSelectedFields,
      ...twitchOptionalUserActivityFields,
      ...members[0].fields,
    }),
    Schema.Struct({
      ...twitchWhisperSelectedFields,
      ...twitchOptionalUserActivityFields,
      ...members[1].fields,
    }),
  ],
).check(
  Schema.makeFilter(
    (value) =>
      twitchUserActivityFieldsMatch(value) &&
      Schema.is(TwitchConnectionProfileSchema)(value) &&
      value.account_id === value.broadcaster_user_id &&
      value.account_id === value.to_user_id &&
      value.account_id === value.broadcastUserId &&
      value.user === value.from_user_name &&
      value.userName === value.from_user_login &&
      value.userId === value.from_user_id,
  ),
);
const legacyFacts = {
  user_groups_status: Schema.optional(Schema.Never),
  moderator_status: Schema.optional(Schema.Never),
  vip_status: Schema.optional(Schema.Never),
  subscription_status: Schema.optional(Schema.Never),
  userGroups: Schema.optional(Schema.Never),
  isModerator: Schema.optional(Schema.Never),
  isVip: Schema.optional(Schema.Never),
  isSubscribed: Schema.optional(Schema.Never),
  subscriptionTier: Schema.optional(Schema.Never),
};
export const TwitchWhisperCapturedFieldsSchema = baseWhisperFieldsSchema
  .mapMembers((members) => [
    Schema.Struct({ ...members[0].fields, ...twitchCommonUserFactFields }),
    Schema.Struct({ ...members[1].fields, ...twitchCommonUserFactFields }),
  ])
  .check(
    Schema.makeFilter(
      (value) =>
        Schema.is(baseWhisperFieldsSchema)(value) &&
        Schema.is(TwitchCommonUserFactsSchema)(value),
    ),
  );
export const TwitchWhisperFieldsSchema = Schema.Union([
  TwitchWhisperCapturedFieldsSchema,
  baseWhisperFieldsSchema
    .mapMembers((members) => [
      Schema.Struct({ ...members[0].fields, ...legacyFacts }),
      Schema.Struct({ ...members[1].fields, ...legacyFacts }),
    ])
    .check(
      Schema.makeFilter((value) => Schema.is(baseWhisperFieldsSchema)(value)),
    ),
]);
export type TwitchWhisperCapturedFields =
  typeof TwitchWhisperCapturedFieldsSchema.Type;
export type TwitchWhisperFields = typeof TwitchWhisperFieldsSchema.Type;
export const twitchWhisperExample = {
  ...twitchConnectionExample,
  ...twitchCommonUserFactsExample,
  activity_history_status: "available",
  userLastActive: "2026-10-24T12:00:00.000Z",
  userPreviousActive: "2026-10-24T11:59:00.000Z",
  from_user_id: "23456",
  from_user_login: "viewer",
  from_user_name: "Viewer",
  to_user_id: "12345",
  to_user_login: "channel",
  to_user_name: "Channel",
  whisper_id: "whisper-example",
  user: "Viewer",
  userName: "viewer",
  userId: "23456",
  userType: "twitch",
  whisperText: "A private message to the connected broadcaster.",
} satisfies TwitchWhisperFields;
export const twitchWhisperFieldLabels: Record<string, string> = {
  ...twitchCommonUserFactLabels,
  activity_history_status:
    "Local public activity history availability (native)",
  userLastActive: "Latest committed public activity (UTC)",
  userPreviousActive: "Prior committed public activity (UTC)",
  from_user_id: "Sender ID",
  from_user_login: "Sender login",
  from_user_name: "Sender name",
  to_user_id: "Recipient ID",
  to_user_login: "Recipient login",
  to_user_name: "Recipient name",
  whisper_id: "Whisper ID (native)",
  whisperText: "Whisper text (native)",
};
export const twitchWhisperUnavailableExample = {
  ...twitchWhisperExample,
  activity_history_status: "unavailable",
  userLastActive: undefined,
  userPreviousActive: undefined,
  user_groups_status: "unavailable",
  moderator_status: "missing-permission",
  vip_status: "unavailable",
  subscription_status: "missing-permission",
  userGroups: undefined,
  isModerator: undefined,
  isVip: undefined,
  isSubscribed: undefined,
  subscriptionTier: undefined,
} satisfies TwitchWhisperCapturedFields;
