import * as Schema from "effect/Schema";
import {
  AutomationRuntimeTextSchema,
  isAutomationValue,
} from "../automation/automation-value";
import { KickMessageIdSchema } from "./kick-chat";
import { KickUserIdSchema, normalizeKickLogin } from "./kick-ban";
export const kickChatMessageEvent = "stream3.kick.chat.message" as const;
export const kickChatMessageEmoteLimit = 50;
export const kickChatMessageBadgeLimit = 20;
const text = (maximum: number) =>
  Schema.String.check(
    Schema.isMaxLength(maximum),
    Schema.makeFilter((value) => !/[\uD800-\uDFFF]/u.test(value)),
  );
const name = text(200).check(Schema.isMinLength(1));
const count = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
const numericId = count.check(Schema.isGreaterThan(0));
const timestamp = text(100).check(Schema.isMinLength(1));
const content = text(2000).check(Schema.isMinLength(1));
const color = text(7).check(
  Schema.makeFilter((value) => value === "" || /^#[\da-f]{6}$/iu.test(value)),
);
const profileImage = text(2000).check(
  Schema.makeFilter((value) => {
    if (!value) return true;
    if (/\s/u.test(value)) return false;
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
const login = text(50).check(
  Schema.makeFilter((value) => normalizeKickLogin(value) === value),
);
const badge = Schema.Struct({
  type: text(100).check(Schema.isMinLength(1)),
  text: text(100).check(Schema.isMinLength(1)),
  count: Schema.optional(count),
});
const badges = Schema.Array(badge).check(
  Schema.isMaxLength(kickChatMessageBadgeLimit),
);
/** Only facts used by source triggers; display and provider reply artwork remain independent. */
export const KickChatMessageWireSchema = Schema.Struct({
  message_id: KickMessageIdSchema,
  created_at: timestamp,
  content,
  broadcaster: Schema.Struct({
    user_id: numericId,
    username: Schema.optional(name),
    profile_picture: Schema.optional(profileImage),
    is_anonymous: Schema.optional(Schema.Literal(false)),
  }),
  sender: Schema.Struct({
    user_id: numericId,
    username: name,
    channel_slug: Schema.optional(text(50).check(Schema.isMinLength(1))),
    is_anonymous: Schema.optional(Schema.Literal(false)),
    identity: Schema.optional(
      Schema.NullOr(
        Schema.Struct({
          username_color: Schema.optional(color),
          badges: Schema.optional(badges),
        }),
      ),
    ),
  }),
});
export const KickChatMessageOriginFieldsSchema = Schema.Struct({
  message_id: KickMessageIdSchema,
  channel_id: KickUserIdSchema,
  user_id: KickUserIdSchema,
  username: name,
  // Retain the old display projection exactly for acknowledgement of pre-source receipts.
  message: text(2000),
  raw_message: content,
  created_at: timestamp,
  broadcaster_username: Schema.optional(name),
  broadcaster_profile_image: Schema.optional(profileImage),
  sender_login: Schema.optional(login),
  sender_color: Schema.optional(color),
  sender_badges: Schema.optional(badges),
});
export type KickChatMessageOriginFields =
  typeof KickChatMessageOriginFieldsSchema.Type;
const availability = Schema.Literals(["available", "unavailable"]);
export const KickChatMessageFieldsSchema = Schema.Struct({
  account_id: KickUserIdSchema,
  broadcaster_user_id: KickUserIdSchema,
  channel_id: KickUserIdSchema,
  observed_at: timestamp,
  created_at: timestamp,
  broadcastUserId: KickUserIdSchema,
  broadcastUser: Schema.optional(name),
  broadcastUsername: Schema.optional(name),
  broadcastUserProfileImage: Schema.optional(profileImage),
  user: name,
  userId: KickUserIdSchema,
  userName: Schema.optional(login),
  userType: Schema.Literal("kick"),
  user_login_status: availability,
  messageId: KickMessageIdSchema,
  message: content,
  messageStripped: text(2000),
  rawInput: content,
  rawInputUrlEncoded: AutomationRuntimeTextSchema,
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
  inputEscapedWords: Schema.optional(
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
  "input.count": count,
  color: Schema.optional(color),
  colorR: Schema.optional(text(3)),
  colorG: Schema.optional(text(3)),
  colorB: Schema.optional(text(3)),
  color_status: availability,
  emotes: Schema.Array(
    Schema.Struct({
      text: text(100).check(Schema.isMinLength(1)),
      id: numericId,
      url: text(2000),
    }),
  ).check(
    Schema.isMaxLength(kickChatMessageEmoteLimit),
    Schema.makeFilter(isAutomationValue),
  ),
  emoteCount: count,
  badge: Schema.optional(
    Schema.Array(
      Schema.Struct({
        id: text(100).check(Schema.isMinLength(1)),
        name: text(100).check(Schema.isMinLength(1)),
        count: Schema.optional(count),
      }),
    ).check(
      Schema.isMaxLength(kickChatMessageBadgeLimit),
      Schema.makeFilter(isAutomationValue),
    ),
  ),
  badgeCount: Schema.optional(count),
  badge_status: availability,
  badge_artwork_status: Schema.Literal("unavailable"),
  isModerator: Schema.optional(Schema.Boolean),
  isSubscribed: Schema.optional(Schema.Boolean),
  internal_status: Schema.Literals(["matched", "unavailable"]),
  isInternal: Schema.optional(Schema.Literal(true)),
  activity_history_status: Schema.optional(availability),
  userPreviousActive: Schema.optional(timestamp),
  user_groups_status: Schema.optional(
    Schema.Literals(["available", "unavailable", "overflow"]),
  ),
  userGroups: Schema.optional(AutomationRuntimeTextSchema),
}).check(
  Schema.makeFilter(
    (value) =>
      (value.internal_status === "matched") === (value.isInternal === true) &&
      (value.user_groups_status === "available") ===
        (value.userGroups !== undefined) &&
      (value.userPreviousActive === undefined ||
        value.activity_history_status === "available") &&
      (value.input_words_status === "available"
        ? value.inputWords !== undefined &&
          value.inputEscapedWords !== undefined &&
          value.inputUrlEncodedWords !== undefined &&
          value.rawInputEscaped !== undefined
        : value.inputWords === undefined &&
          value.inputEscapedWords === undefined &&
          value.inputUrlEncodedWords === undefined &&
          value.rawInputEscaped === undefined),
  ),
);
export type KickChatMessageFields = typeof KickChatMessageFieldsSchema.Type;
export const kickChatMessageExample: KickChatMessageFields = {
  account_id: "123",
  broadcaster_user_id: "123",
  channel_id: "123",
  observed_at: "2026-10-25T10:00:00.123Z",
  created_at: "2026-10-25T10:00:00.123456789Z",
  broadcastUserId: "123",
  broadcastUser: "Creator",
  broadcastUsername: "Creator",
  broadcastUserProfileImage: "https://example.com/creator.webp",
  user: "Viewer",
  userId: "456",
  userName: "viewer",
  userType: "kick",
  user_login_status: "available",
  messageId: "11111111-1111-4111-8111-111111111111",
  message: "Hello [emote:4148074:HYPERCLAP] world",
  messageStripped: "Hello  world",
  rawInput: "Hello [emote:4148074:HYPERCLAP] world",
  rawInputUrlEncoded: "Hello%20%5Bemote%3A4148074%3AHYPERCLAP%5D%20world",
  rawInputEscaped: "Hello \\[emote:4148074:HYPERCLAP\\] world",
  input_words_status: "available",
  inputWords: ["Hello", "[emote:4148074:HYPERCLAP]", "world"],
  inputEscapedWords: ["Hello", "\\[emote:4148074:HYPERCLAP\\]", "world"],
  inputUrlEncodedWords: ["Hello", "%5Bemote%3A4148074%3AHYPERCLAP%5D", "world"],
  "input.count": 3,
  color: "#FF5733",
  colorR: "255",
  colorG: "87",
  colorB: "51",
  color_status: "available",
  emotes: [
    {
      text: "HYPERCLAP",
      id: 4148074,
      url: "https://files.kick.com/emotes/4148074/fullsize",
    },
  ],
  emoteCount: 1,
  badge: [{ id: "subscriber", name: "Subscriber", count: 3 }],
  badgeCount: 1,
  badge_status: "available",
  badge_artwork_status: "unavailable",
  isModerator: false,
  isSubscribed: true,
  internal_status: "unavailable",
};
