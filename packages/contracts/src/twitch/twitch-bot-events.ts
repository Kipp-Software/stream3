import * as Schema from "effect/Schema";
import {
  TwitchConnectionProfileSchema,
  twitchConnectionExample,
} from "./twitch-connection-events";
export const AccountRoleSchema = Schema.Literals(["broadcaster", "bot"]);
export type AccountRole = typeof AccountRoleSchema.Type;
export const AccountAuthTargetSchema = Schema.Struct({
  provider: Schema.Literals(["twitch", "kick", "youtube"]),
  role: Schema.optional(AccountRoleSchema),
});
export type AccountAuthTarget = typeof AccountAuthTargetSchema.Type;
export const twitchBotEventNames = [
  "stream3.twitch.bot.chat.connected",
  "stream3.twitch.bot.chat.disconnected",
] as const;
export type TwitchBotEvent = (typeof twitchBotEventNames)[number];
export function isTwitchBotEvent(value: string): value is TwitchBotEvent {
  return twitchBotEventNames.some((event) => event === value);
}
const identity = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(100),
);
const base = {
  account_id: identity,
  broadcaster_user_id: identity,
  bot_user_id: identity,
  observed_at: Schema.String.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(100),
  ),
};
export const TwitchBotConnectionFieldsSchema =
  TwitchConnectionProfileSchema.mapMembers((members) => [
    Schema.Struct({ ...base, ...members[0].fields }),
    Schema.Struct({ ...base, ...members[1].fields }),
  ]).check(
    Schema.makeFilter(
      (fields) =>
        Schema.is(TwitchConnectionProfileSchema)(fields) &&
        fields.account_id === fields.broadcaster_user_id &&
        fields.broadcastUserId === fields.broadcaster_user_id,
    ),
  );
export type TwitchBotConnectionFields =
  typeof TwitchBotConnectionFieldsSchema.Type;
export const twitchBotConnectionExample = {
  ...twitchConnectionExample,
  bot_user_id: "45678",
} satisfies TwitchBotConnectionFields;
