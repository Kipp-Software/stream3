export const twitchSharedModerationEventNames = [
  "channel.moderate.shared_chat_delete",
  "channel.moderate.shared_chat_ban",
  "channel.moderate.shared_chat_timeout",
  "channel.moderate.shared_chat_unban",
  "channel.moderate.shared_chat_untimeout",
] as const;
export type TwitchSharedModerationEvent =
  (typeof twitchSharedModerationEventNames)[number];
export function isTwitchSharedModerationEvent(
  value: string,
): value is TwitchSharedModerationEvent {
  return twitchSharedModerationEventNames.some((name) => name === value);
}
