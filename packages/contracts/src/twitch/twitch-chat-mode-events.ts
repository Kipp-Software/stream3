import * as Schema from "effect/Schema";
import type { AutomationValue } from "../automation/automation-value";
const text = (max: number) =>
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(max));
const duration = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
const snapshotFields = {
  emote_mode: Schema.Boolean,
  follower_mode: Schema.Boolean,
  follower_mode_duration_minutes: Schema.NullOr(duration),
  slow_mode: Schema.Boolean,
  slow_mode_wait_time_seconds: Schema.NullOr(duration),
  subscriber_mode: Schema.Boolean,
  unique_chat_mode: Schema.Boolean,
};
const validSnapshot = (value: {
  follower_mode: boolean;
  follower_mode_duration_minutes: number | null;
  slow_mode: boolean;
  slow_mode_wait_time_seconds: number | null;
}) =>
  (value.follower_mode === (value.follower_mode_duration_minutes !== null) &&
    value.slow_mode === (value.slow_mode_wait_time_seconds !== null)) ||
  "Enabled modes require a duration; disabled modes require null.";
export const TwitchChatSettingsSnapshotSchema = Schema.Struct(
  snapshotFields,
).check(Schema.makeFilter(validSnapshot));
export const TwitchChatSettingsWireSchema = Schema.Struct({
  broadcaster_user_id: text(512),
  broadcaster_user_login: text(100),
  broadcaster_user_name: text(200),
  ...snapshotFields,
}).check(Schema.makeFilter(validSnapshot));
export type TwitchChatSettingsSnapshot =
  typeof TwitchChatSettingsSnapshotSchema.Type;
export const twitchChatModeEventNames = [
  "channel.chat.mode.emote.off",
  "channel.chat.mode.emote.on",
  "channel.chat.mode.follower.changed",
  "channel.chat.mode.follower.off",
  "channel.chat.mode.follower.on",
  "channel.chat.mode.slow.changed",
  "channel.chat.mode.slow.off",
  "channel.chat.mode.slow.on",
  "channel.chat.mode.subscriber.off",
  "channel.chat.mode.subscriber.on",
  "channel.chat.mode.unique.off",
  "channel.chat.mode.unique.on",
] as const;
export type TwitchChatModeEvent = (typeof twitchChatModeEventNames)[number];
export const isTwitchChatModeEvent = (
  value: string,
): value is TwitchChatModeEvent =>
  twitchChatModeEventNames.some((event) => event === value);
export const twitchChatModeLabels = Object.fromEntries(
  twitchChatModeEventNames.map((event) => {
    const parts = event.split(".");
    return [
      event,
      `Twitch ${parts[3]![0]!.toUpperCase()}${parts[3]!.slice(1)} Mode ${parts[4]![0]!.toUpperCase()}${parts[4]!.slice(1)}`,
    ];
  }),
) as Record<TwitchChatModeEvent, string>;
export function twitchChatModeExample(
  event: TwitchChatModeEvent,
): Record<string, AutomationValue> {
  const mode = event.split(".")[3];
  const enabled = !event.endsWith(".off");
  const fields: Record<string, AutomationValue> = {
    account_id: "12345",
    broadcaster_user_id: "12345",
    broadcaster_user_login: "channel",
    broadcaster_user_name: "Channel",
    emote_mode: false,
    follower_mode: false,
    follower_mode_duration_minutes: null,
    slow_mode: false,
    slow_mode_wait_time_seconds: null,
    subscriber_mode: false,
    unique_chat_mode: false,
  };
  if (mode === "emote") {
    fields.emote_mode = enabled;
    fields.emoteMode = enabled;
  }
  if (mode === "follower") {
    fields.follower_mode = enabled;
    fields.follower_mode_duration_minutes = enabled ? 23 : null;
    fields.followerMode = enabled;
    fields.followerModeDuration = enabled ? 23 : 0;
  }
  if (mode === "slow") {
    fields.slow_mode = enabled;
    fields.slow_mode_wait_time_seconds = enabled ? 23 : null;
    fields.slowMode = enabled;
    fields.slowModeWaitTime = enabled ? 23 : 0;
  }
  if (mode === "subscriber") {
    fields.subscriber_mode = enabled;
    fields.subscriberOnly = enabled;
  }
  if (mode === "unique") {
    fields.unique_chat_mode = enabled;
    fields.uniqueMode = enabled;
  }
  return fields;
}
export const twitchChatModeExamples = Object.fromEntries(
  twitchChatModeEventNames.map((event) => [
    event,
    twitchChatModeExample(event),
  ]),
) as Record<TwitchChatModeEvent, Record<string, AutomationValue>>;
