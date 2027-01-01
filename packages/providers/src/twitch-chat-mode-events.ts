import * as Schema from "effect/Schema";
import {
  TwitchChatSettingsWireSchema,
  TwitchChatSettingsSnapshotSchema,
  type TwitchChatSettingsSnapshot,
  type TwitchChatModeEvent,
  type AutomationRuntimeFields,
} from "@stream3/contracts";

export function projectTwitchChatSettings(payload: unknown) {
  const wire = Schema.decodeUnknownSync(TwitchChatSettingsWireSchema)(payload);
  return {
    channelId: wire.broadcaster_user_id,
    fields: { ...wire },
    snapshot: Schema.decodeUnknownSync(TwitchChatSettingsSnapshotSchema)(wire),
  };
}
export function compareTwitchChatSettings(
  previous: TwitchChatSettingsSnapshot,
  current: TwitchChatSettingsSnapshot,
): { event: TwitchChatModeEvent; fields: AutomationRuntimeFields }[] {
  const events: {
    event: TwitchChatModeEvent;
    fields: AutomationRuntimeFields;
  }[] = [];
  if (previous.emote_mode !== current.emote_mode)
    events.push({
      event: current.emote_mode
        ? "channel.chat.mode.emote.on"
        : "channel.chat.mode.emote.off",
      fields: { emoteMode: current.emote_mode },
    });
  if (
    previous.follower_mode !== current.follower_mode ||
    previous.follower_mode_duration_minutes !==
      current.follower_mode_duration_minutes
  ) {
    const fields = {
      followerMode: current.follower_mode,
      followerModeDuration: current.follower_mode_duration_minutes ?? 0,
    };
    events.push({ event: "channel.chat.mode.follower.changed", fields });
    if (previous.follower_mode !== current.follower_mode)
      events.push({
        event: current.follower_mode
          ? "channel.chat.mode.follower.on"
          : "channel.chat.mode.follower.off",
        fields,
      });
  }
  if (
    previous.slow_mode !== current.slow_mode ||
    previous.slow_mode_wait_time_seconds !== current.slow_mode_wait_time_seconds
  ) {
    const fields = {
      slowMode: current.slow_mode,
      slowModeWaitTime: current.slow_mode_wait_time_seconds ?? 0,
    };
    events.push({ event: "channel.chat.mode.slow.changed", fields });
    if (previous.slow_mode !== current.slow_mode)
      events.push({
        event: current.slow_mode
          ? "channel.chat.mode.slow.on"
          : "channel.chat.mode.slow.off",
        fields,
      });
  }
  if (previous.subscriber_mode !== current.subscriber_mode)
    events.push({
      event: current.subscriber_mode
        ? "channel.chat.mode.subscriber.on"
        : "channel.chat.mode.subscriber.off",
      fields: { subscriberOnly: current.subscriber_mode },
    });
  if (previous.unique_chat_mode !== current.unique_chat_mode)
    events.push({
      event: current.unique_chat_mode
        ? "channel.chat.mode.unique.on"
        : "channel.chat.mode.unique.off",
      fields: { uniqueMode: current.unique_chat_mode },
    });
  return events;
}
