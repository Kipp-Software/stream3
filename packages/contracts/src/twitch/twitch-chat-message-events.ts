import { ChatMentionSchema } from "../integrations/chat";
import * as Schema from "effect/Schema";
import {
  AutomationRuntimeTextSchema,
  isAutomationValue,
  encodeAutomationText,
  escapeAutomationRegex,
} from "../automation/automation-value";
import { TwitchConnectionProfileSchema } from "./twitch-connection-events";
import {
  TwitchActivityHistoryStatusSchema,
  TwitchActivityHistoryTimeSchema,
  twitchActivityHistoryFieldsMatch,
} from "./twitch-activity-history";
import {
  twitchUserGroupFactFields,
  twitchUserGroupFieldsMatch,
} from "./twitch-common-user-facts";
export const twitchChatMessageEvent = "stream3.twitch.chat.message" as const;
const text = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const id = text(512).check(Schema.isMinLength(1));
const login = text(100).check(Schema.isMinLength(1));
const name = text(200).check(Schema.isMinLength(1));
const count = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
const nullable = <S extends Schema.Top>(schema: S) =>
  Schema.optional(Schema.NullOr(schema));
const url = text(2000).check(
  Schema.makeFilter((value) => {
    try {
      for (let index = 0; index < value.length; index++)
        if (value.charCodeAt(index) <= 32) return false;
      const parsed = new URL(value);
      return (
        parsed.protocol === "https:" && !parsed.username && !parsed.password
      );
    } catch {
      return false;
    }
  }),
);
export const TwitchChatMessageBadgeSchema = Schema.Struct({
  set_id: id,
  id,
  info: text(2000),
});
const badges = Schema.Array(TwitchChatMessageBadgeSchema).check(
  Schema.isMaxLength(20),
);
export const TwitchChatMessageFragmentSchema = Schema.Struct({
  type: Schema.Literals(["text", "emote", "cheermote", "mention", "gif"]),
  text: AutomationRuntimeTextSchema,
  emote: nullable(
    Schema.Struct({
      id,
      emote_set_id: Schema.optional(id),
      owner_id: Schema.optional(text(512)),
      format: Schema.optional(
        Schema.Array(Schema.Literals(["static", "animated"])).check(
          Schema.isMaxLength(2),
        ),
      ),
    }),
  ),
  cheermote: nullable(
    Schema.Struct({ prefix: login, bits: count, tier: count }),
  ),
  mention: nullable(
    Schema.Struct({ user_id: id, user_login: login, user_name: name }),
  ),
  gif: nullable(
    Schema.Struct({ id: Schema.optional(id), url: Schema.optional(url) }),
  ),
});
const fragments = Schema.Array(TwitchChatMessageFragmentSchema).check(
  Schema.isMaxLength(100),
);
const reply = Schema.Struct({
  parent_message_id: id,
  parent_user_id: id,
  parent_user_login: login,
  parent_user_name: name,
  parent_message_body: AutomationRuntimeTextSchema,
  thread_message_id: id,
  thread_user_id: id,
  thread_user_login: login,
  thread_user_name: name,
});
const wireFields = {
  broadcaster_user_id: id,
  broadcaster_user_login: login,
  broadcaster_user_name: name,
  chatter_user_id: id,
  chatter_user_login: login,
  chatter_user_name: name,
  message_id: id,
  badges,
  color: text(7).check(
    Schema.makeFilter((value) => value === "" || /^#[\da-f]{6}$/iu.test(value)),
  ),
  message_type: Schema.Literals([
    "text",
    "channel_points_highlighted",
    "channel_points_sub_only",
    "user_intro",
    "power_ups_message_effect",
    "power_ups_gigantified_emote",
  ]),
  cheer: nullable(Schema.Struct({ bits: count })),
  reply: nullable(reply),
  channel_points_custom_reward_id: nullable(id),
  source_broadcaster_user_id: nullable(id),
  source_broadcaster_user_login: nullable(login),
  source_broadcaster_user_name: nullable(name),
  source_message_id: nullable(id),
  source_badges: nullable(badges),
};
function fragmentsMatch(
  text: string,
  fragments: readonly { readonly text: string }[],
): boolean {
  let offset = 0;
  for (const fragment of fragments) {
    if (!text.startsWith(fragment.text, offset)) return false;
    offset += fragment.text.length;
    if (offset > text.length) return false;
  }
  return offset === text.length;
}
export const TwitchChatMessageWireSchema = Schema.Struct({
  ...wireFields,
  message: Schema.Struct({ text: AutomationRuntimeTextSchema, fragments }),
}).check(
  Schema.makeFilter((value) =>
    fragmentsMatch(value.message.text, value.message.fragments),
  ),
);
export type TwitchChatMessageWire = typeof TwitchChatMessageWireSchema.Type;
export const TwitchChatMessageOriginFieldsSchema = Schema.Struct({
  ...wireFields,
  channel_id: id,
  message_text: AutomationRuntimeTextSchema,
  message_fragments: fragments,
}).check(
  Schema.makeFilter(
    (value) =>
      value.channel_id === value.broadcaster_user_id &&
      fragmentsMatch(value.message_text, value.message_fragments),
  ),
);
export type TwitchChatMessageOriginFields =
  typeof TwitchChatMessageOriginFieldsSchema.Type;
export const TwitchChatContextFactsSchema = Schema.Struct({
  internal_status: Schema.optional(Schema.Literals(["matched", "unavailable"])),
  internal: Schema.optional(Schema.Literal(true)),
  shared_chat_status: Schema.optional(
    Schema.Literals(["available", "unavailable"]),
  ),
  inSharedChat: Schema.optional(Schema.Boolean),
  shared_chat_observed_at: Schema.optional(text(100)),
}).check(
  Schema.makeFilter(
    (value) =>
      (value.internal_status === "matched"
        ? value.internal === true
        : value.internal === undefined) &&
      (value.shared_chat_status === "available"
        ? value.inSharedChat !== undefined &&
          value.shared_chat_observed_at !== undefined &&
          Number.isFinite(Date.parse(value.shared_chat_observed_at))
        : value.inSharedChat === undefined &&
          value.shared_chat_observed_at === undefined),
  ),
);
export type TwitchChatContextFacts = typeof TwitchChatContextFactsSchema.Type;
const artwork = Schema.Literals(["available", "partial", "unavailable"]);
export const TwitchChatSourceEmoteSchema = Schema.Struct({
  Type: text(100),
  StartIndex: count,
  EndIndex: count,
  ImageUrl: Schema.optional(url),
  Name: AutomationRuntimeTextSchema,
  Id: id,
}).check(Schema.makeFilter((value) => value.EndIndex >= value.StartIndex));
export const TwitchChatSourceBadgeSchema = Schema.Struct({
  Name: id,
  Version: id,
  ImageUrl: Schema.optional(url),
});
const sourceFields = {
  ...TwitchChatContextFactsSchema.fields,
  account_id: id,
  broadcaster_user_id: id,
  channel_id: id,
  observed_at: text(100),
  message_type: wireFields.message_type,
  user: name,
  userName: login,
  userId: id,
  userType: Schema.Literal("twitch"),
  user_groups_status: Schema.optional(
    twitchUserGroupFactFields.user_groups_status,
  ),
  userGroups: twitchUserGroupFactFields.userGroups,
  activity_history_status: Schema.optional(TwitchActivityHistoryStatusSchema),
  userLastActive: Schema.optional(TwitchActivityHistoryTimeSchema),
  userPreviousActive: Schema.optional(TwitchActivityHistoryTimeSchema),
  isModerator: Schema.Boolean,
  isVip: Schema.Boolean,
  isSubscribed: Schema.Boolean,
  monthsSubscribed: Schema.optional(count),
  badges: Schema.Array(TwitchChatSourceBadgeSchema).check(
    Schema.isMaxLength(20),
    Schema.makeFilter(isAutomationValue),
  ),
  badgeCount: count,
  badge_artwork_status: artwork,
  msgId: id,
  bits: count,
  role: Schema.Literals([1, 2, 3, 4]),
  color: wireFields.color,
  colorR: Schema.optional(text(3)),
  colorG: Schema.optional(text(3)),
  colorB: Schema.optional(text(3)),
  message: AutomationRuntimeTextSchema,
  messageStripped: AutomationRuntimeTextSchema,
  messageCheermotesStripped: AutomationRuntimeTextSchema,
  mentions_status: Schema.optional(Schema.Literals(["available", "overflow"])),
  mentions: Schema.optional(
    Schema.Array(ChatMentionSchema).check(Schema.isMaxLength(24)),
  ),
  emoteCount: count,
  emotes: Schema.Array(TwitchChatSourceEmoteSchema).check(
    Schema.isMaxLength(50),
    Schema.makeFilter(isAutomationValue),
  ),
  emote_artwork_status: artwork,
  isHighlight: Schema.Boolean,
  isReply: Schema.Boolean,
  rawInput: AutomationRuntimeTextSchema,
  irc_metadata_status: Schema.optional(
    Schema.Literals(["matched", "unavailable"]),
  ),
  firstMessage: Schema.optional(Schema.Boolean),
  isAction: Schema.optional(Schema.Boolean),
  rawInputUrlEncoded: Schema.optional(AutomationRuntimeTextSchema),
  rawInputEscaped: Schema.optional(AutomationRuntimeTextSchema),
  input_words_status: Schema.optional(
    Schema.Literals(["available", "overflow"]),
  ),
  inputWords: Schema.optional(
    Schema.Array(AutomationRuntimeTextSchema).check(
      Schema.isMaxLength(100),
      Schema.makeFilter(isAutomationValue),
    ),
  ),
  inputUrlEncodedWords: Schema.optional(
    Schema.Array(AutomationRuntimeTextSchema).check(
      Schema.isMaxLength(100),
      Schema.makeFilter(isAutomationValue),
    ),
  ),
  inputEscapedWords: Schema.optional(
    Schema.Array(AutomationRuntimeTextSchema).check(
      Schema.isMaxLength(100),
      Schema.makeFilter(isAutomationValue),
    ),
  ),
  fromSharedChat: Schema.Boolean,
  "reply.msgId": Schema.optional(id),
  "reply.userId": Schema.optional(id),
  "reply.userLogin": Schema.optional(login),
  "reply.userName": Schema.optional(name),
  "reply.msgBody": Schema.optional(AutomationRuntimeTextSchema),
  "reply.threadMsgId": Schema.optional(id),
  "reply.threadUserLogin": Schema.optional(login),
  source_broadcaster_user_id: wireFields.source_broadcaster_user_id,
  source_broadcaster_user_login: wireFields.source_broadcaster_user_login,
  source_broadcaster_user_name: wireFields.source_broadcaster_user_name,
  source_message_id: wireFields.source_message_id,
};
function artworkMatches(
  entries: readonly { readonly ImageUrl?: string }[],
  status: "available" | "partial" | "unavailable",
): boolean {
  const present = entries.filter(
    (entry) => entry.ImageUrl !== undefined,
  ).length;
  return (
    status ===
    (present === entries.length
      ? "available"
      : present === 0
        ? "unavailable"
        : "partial")
  );
}
export const TwitchChatMessageFieldsSchema =
  TwitchConnectionProfileSchema.mapMembers((members) => [
    Schema.Struct({ ...sourceFields, ...members[0].fields }),
    Schema.Struct({ ...sourceFields, ...members[1].fields }),
  ]).check(
    Schema.makeFilter(
      (value) =>
        twitchUserGroupFieldsMatch(
          value.user_groups_status,
          value.userGroups,
        ) &&
        twitchActivityHistoryFieldsMatch(
          value.activity_history_status,
          value.userLastActive,
          value.userPreviousActive,
        ) &&
        Schema.is(TwitchConnectionProfileSchema)(value) &&
        value.account_id === value.broadcaster_user_id &&
        value.channel_id === value.account_id &&
        value.broadcastUserId === value.account_id &&
        value.isModerator ===
          value.badges.some((badge) => badge.Name === "moderator") &&
        value.isVip === value.badges.some((badge) => badge.Name === "vip") &&
        value.isSubscribed ===
          value.badges.some(
            (badge) => badge.Name === "subscriber" || badge.Name === "founder",
          ) &&
        value.role ===
          (value.userId === value.account_id ||
          value.badges.some((badge) => badge.Name === "broadcaster")
            ? 4
            : value.isModerator
              ? 3
              : value.isVip
                ? 2
                : 1) &&
        value.message === value.rawInput &&
        Schema.is(TwitchChatContextFactsSchema)(value) &&
        (value.irc_metadata_status === "matched"
          ? value.isAction !== undefined
          : value.firstMessage === undefined && value.isAction === undefined) &&
        (value.input_words_status === "available"
          ? value.rawInputUrlEncoded === encodeAutomationText(value.rawInput) &&
            value.rawInputEscaped === escapeAutomationRegex(value.rawInput) &&
            value.inputWords !== undefined &&
            value.inputUrlEncodedWords !== undefined &&
            value.inputEscapedWords !== undefined &&
            value.inputWords.length === value.rawInput.split(" ").length &&
            value.inputUrlEncodedWords.length === value.inputWords.length &&
            value.inputEscapedWords.length === value.inputWords.length &&
            value.inputWords.every(
              (word, index) =>
                word === value.rawInput.split(" ")[index] &&
                value.inputUrlEncodedWords![index] ===
                  encodeAutomationText(word) &&
                value.inputEscapedWords![index] === escapeAutomationRegex(word),
            )
          : value.rawInputUrlEncoded === undefined &&
            value.rawInputEscaped === undefined &&
            value.inputWords === undefined &&
            value.inputUrlEncodedWords === undefined &&
            value.inputEscapedWords === undefined) &&
        value.emoteCount === value.emotes.length &&
        value.badgeCount === value.badges.length &&
        artworkMatches(value.emotes, value.emote_artwork_status) &&
        artworkMatches(value.badges, value.badge_artwork_status) &&
        value.isReply === (value["reply.msgId"] !== undefined) &&
        [
          "reply.userId",
          "reply.userLogin",
          "reply.userName",
          "reply.msgBody",
          "reply.threadMsgId",
          "reply.threadUserLogin",
        ].every((key) => key in value === value.isReply) &&
        value.fromSharedChat ===
          (typeof value.source_broadcaster_user_id === "string" &&
            value.source_broadcaster_user_id !== value.account_id) &&
        (value.monthsSubscribed === undefined || value.isSubscribed) &&
        (value.color === ""
          ? value.colorR === undefined &&
            value.colorG === undefined &&
            value.colorB === undefined
          : value.colorR === String(parseInt(value.color.slice(1, 3), 16)) &&
            value.colorG === String(parseInt(value.color.slice(3, 5), 16)) &&
            value.colorB === String(parseInt(value.color.slice(5, 7), 16))) &&
        value.emotes.every(
          (emote) =>
            emote.EndIndex < value.message.length &&
            value.message.slice(emote.StartIndex, emote.EndIndex + 1) ===
              emote.Name,
        ),
    ),
  );
export type TwitchChatMessageFields = typeof TwitchChatMessageFieldsSchema.Type;
export const twitchChatMessageExample = {
  account_id: "12345",
  broadcaster_user_id: "12345",
  channel_id: "12345",
  observed_at: "2026-10-24T12:00:00.000Z",
  message_type: "text",
  profile_status: "available",
  broadcastUserId: "12345",
  broadcastUser: "Channel",
  broadcastUserName: "channel",
  broadcastIsAffiliate: false,
  broadcastIsPartner: true,
  user: "Viewer",
  userName: "viewer",
  userId: "23456",
  userType: "twitch",
  user_groups_status: "available",
  userGroups: "Regulars,Community",
  activity_history_status: "available",
  userLastActive: "2026-10-24T12:00:00.000Z",
  userPreviousActive: "2026-10-24T11:59:00.000Z",
  isModerator: false,
  isVip: true,
  isSubscribed: true,
  monthsSubscribed: 12,
  badges: [
    { Name: "vip", Version: "1" },
    { Name: "subscriber", Version: "12" },
  ],
  badgeCount: 2,
  badge_artwork_status: "unavailable",
  msgId: "chat-example",
  bits: 0,
  role: 2,
  color: "#E580FF",
  colorR: "229",
  colorG: "128",
  colorB: "255",
  message: "Hello Kappa",
  rawInput: "Hello Kappa",
  rawInputUrlEncoded: "Hello%20Kappa",
  rawInputEscaped: "Hello Kappa",
  input_words_status: "available",
  inputWords: ["Hello", "Kappa"],
  inputUrlEncodedWords: ["Hello", "Kappa"],
  inputEscapedWords: ["Hello", "Kappa"],
  messageStripped: "Hello ",
  messageCheermotesStripped: "Hello Kappa",
  emoteCount: 1,
  emotes: [
    {
      Type: "Twitch",
      StartIndex: 6,
      EndIndex: 10,
      Name: "Kappa",
      Id: "25",
      ImageUrl: "https://static-cdn.jtvnw.net/emoticons/v2/25/static/dark/2.0",
    },
  ],
  emote_artwork_status: "available",
  isHighlight: false,
  isReply: true,
  "reply.msgId": "parent-message",
  "reply.userId": "34567",
  "reply.userLogin": "friend",
  "reply.userName": "Friend",
  "reply.msgBody": "Hello\\sworld",
  "reply.threadMsgId": "thread-message",
  "reply.threadUserLogin": "friend",
  fromSharedChat: true,
  source_broadcaster_user_id: "45678",
  source_broadcaster_user_login: "origin",
  source_broadcaster_user_name: "Origin",
  source_message_id: "original-message",
} satisfies TwitchChatMessageFields;
export const twitchChatMessageFieldLabels: Record<string, string> = {
  internal_status: "Acknowledged stream3 sender evidence (native)",
  internal: "Sent by this stream3 process (exact acknowledgement)",
  shared_chat_status: "Shared session observation availability (native)",
  inSharedChat: "Channel was in the observed shared session",
  shared_chat_observed_at: "Shared session observed at (UTC)",
  irc_metadata_status: "Exact message IRC metadata availability (native)",
  firstMessage: "First message in channel (provider IRC evidence)",
  isAction: "Action message (provider IRC evidence)",
  rawInputUrlEncoded: "URL-encoded message (native encoding policy)",
  rawInputEscaped: "Regex-escaped message (native literal policy)",
  input_words_status: "Complete input words availability (native)",
  inputWords: "Complete space-delimited input words (zero-based array)",
  inputUrlEncodedWords: "Complete URL-encoded input words (zero-based array)",
  inputEscapedWords: "Complete regex-escaped input words (zero-based array)",
  user_groups_status: "Local groups availability (native)",
  userGroups: "Local user groups (complete comma list)",
  activity_history_status: "Local public activity history availability",
  userLastActive: "Latest committed public activity (UTC)",
  userPreviousActive: "Prior committed public activity (UTC)",
  badge_artwork_status: "Badge artwork availability",
  emote_artwork_status: "Emote artwork availability",
  monthsSubscribed: "Subscriber badge months",
  role: "Role (numeric source policy)",
  badges: "Receiver-channel badges",
  badgeCount: "Badge count",
  emotes: "Complete emote list",
  emoteCount: "Emote count",
  messageStripped: "Message without emotes",
  messageCheermotesStripped: "Message without cheermotes",
  rawInput: "Original message text",
  msgId: "Message ID",
  colorR: "Red component (string)",
  colorG: "Green component (string)",
  colorB: "Blue component (string)",
  "reply.msgBody": "Reply body (spaces escaped)",
  "reply.threadUserLogin": "Reply thread login",
  source_broadcaster_user_name: "Origin channel name",
  source_broadcaster_user_login: "Origin channel login",
  source_broadcaster_user_id: "Origin channel ID",
  source_message_id: "Origin message ID",
};
