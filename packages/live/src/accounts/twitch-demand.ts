import {
  alertProviderEvents,
  twitchOperationalDescriptors,
  twitchChatMessageEvent,
} from "@stream3/contracts";
import type { EventDemand } from "../automation/event-demand.ts";
// These feeds have persistent product consumers: chat/moderation, activity history,
// alert playback, metric continuity and account/bot readiness. They are not tied to
// whether an editor happens to be visible.
const core = new Set([
  ...alertProviderEvents
    .filter((event) => event.platform === "twitch")
    .map((event) => event.type),
  "channel.chat.message",
  "channel.chat_settings.update",
  "channel.chat.notification",
  "channel.chat.message_delete",
  "channel.chat.clear",
  "channel.chat.clear_user_messages",
  "channel.shared_chat.begin",
  "channel.shared_chat.update",
  "channel.shared_chat.end",
  "user.whisper.message",
]);
const operational = twitchOperationalDescriptors
  .map((item) => item.type)
  .sort((a, b) => b.length - a.length);
/** Normalized variants (e.g. moderate.ban) share their wire parent (moderate).
 * Exact identity or dotted child only: no substring/permission-based demand. */
export function twitchDemand(demand: EventDemand, accountId: string) {
  const selection = demand.events("twitch", accountId);
  const requested = new Set(core);
  if (selection.type === "all")
    for (const type of operational) requested.add(type);
  else
    for (const event of selection.events) {
      const type = operational.find(
        (type) => event === type || event.startsWith(type + "."),
      );
      if (type) requested.add(type);
      if (event.startsWith("channel.chat.mode."))
        requested.add("channel.chat_settings.update");
      if (event === "stream3.twitch.bot.whisper.received")
        requested.add("user.whisper.message");
    }
  return requested;
}

/** Published source events and native chat workflows require ordered raw delivery. */
export function twitchChatSourceDemand(
  demand: EventDemand,
  accountId: string,
): boolean {
  const selected = demand.events("twitch", accountId);
  return (
    selected.type === "all" ||
    selected.events.has("") ||
    selected.events.has(twitchChatMessageEvent) ||
    selected.events.has("stream3.twitch.first_message") ||
    selected.events.has("channel.chat.message")
  );
}
