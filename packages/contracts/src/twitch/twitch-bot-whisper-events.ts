import * as Schema from "effect/Schema";
import { TwitchConnectionProfileSchema } from "./twitch-connection-events";
import {
  twitchWhisperSelectedFields,
  twitchWhisperExample,
} from "./twitch-whisper-events";
import {
  TwitchCommonUserFactsSchema,
  twitchCommonUserFactFields,
  twitchUserActivityFieldsMatch,
  twitchOptionalUserActivityFields,
} from "./twitch-common-user-facts";
export const twitchBotWhisperEvent =
  "stream3.twitch.bot.whisper.received" as const;
const identity = twitchWhisperSelectedFields.account_id;
const fields = {
  ...twitchWhisperSelectedFields,
  ...twitchOptionalUserActivityFields,
  bot_user_id: identity,
  recipient_account_id: identity,
};
export const TwitchBotWhisperBaseFieldsSchema =
  TwitchConnectionProfileSchema.mapMembers((members) => [
    Schema.Struct({ ...fields, ...members[0].fields }),
    Schema.Struct({ ...fields, ...members[1].fields }),
  ]).check(
    Schema.makeFilter(
      (value) =>
        twitchUserActivityFieldsMatch(value) &&
        Schema.is(TwitchConnectionProfileSchema)(value) &&
        value.account_id === value.broadcaster_user_id &&
        value.account_id === value.broadcastUserId &&
        value.bot_user_id === value.recipient_account_id &&
        value.bot_user_id === value.to_user_id &&
        value.user === value.from_user_name &&
        value.userName === value.from_user_login &&
        value.userId === value.from_user_id,
    ),
  );
export type TwitchBotWhisperBaseFields =
  typeof TwitchBotWhisperBaseFieldsSchema.Type;
export const TwitchBotWhisperFieldsSchema =
  TwitchBotWhisperBaseFieldsSchema.mapMembers((members) => [
    Schema.Struct({ ...members[0].fields, ...twitchCommonUserFactFields }),
    Schema.Struct({ ...members[1].fields, ...twitchCommonUserFactFields }),
  ]).check(
    Schema.makeFilter(
      (value) =>
        Schema.is(TwitchBotWhisperBaseFieldsSchema)(value) &&
        Schema.is(TwitchCommonUserFactsSchema)(value),
    ),
  );
export type TwitchBotWhisperFields = typeof TwitchBotWhisperFieldsSchema.Type;
export const TwitchBotWhisperEventsSchema = Schema.Struct({
  status: Schema.Literals([
    "offline",
    "connecting",
    "listening",
    "unavailable",
  ]),
  error: Schema.NullOr(Schema.String.check(Schema.isMaxLength(2000))),
});
export type TwitchBotWhisperEvents = typeof TwitchBotWhisperEventsSchema.Type;
export const twitchBotWhisperExample = {
  ...twitchWhisperExample,
  bot_user_id: "45678",
  recipient_account_id: "45678",
  to_user_id: "45678",
  to_user_login: "channelbot",
  to_user_name: "ChannelBot",
  whisperText: "A private message sent to the independently connected bot.",
} satisfies TwitchBotWhisperFields;
