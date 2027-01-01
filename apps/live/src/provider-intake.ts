import { isYoutubeModerationType } from "@stream3/providers/youtube-moderation-events";
import { isYoutubeModeType } from "@stream3/providers/youtube-mode-events";
import { isYoutubeChatMessageType } from "@stream3/providers/youtube-chat-message-events";
import {
  type PlatformEvent,
  isYoutubeSupportEvent,
  isYoutubeGiftEvent,
  isYoutubeMembershipEvent,
  isYoutubePollEvent,
  isYoutubeModeEvent,
  isYoutubeModerationEvent,
  isYoutubeChatMessageEvent,
  isYoutubePresenceEvent,
  isYoutubeNewSubscriberEvent,
  isYoutubeBroadcastEvent,
  isTwitchConnectionEvent,
  isTwitchBotEvent,
  isTwitchEmoteEvent,
  isTwitchSubCounterRolloverEvent,
  isTwitchPyramidEvent,
} from "@stream3/contracts";
import type { AccountEventAuthority } from "@stream3/live/accounts/event-authority";
import type { MetricsError } from "@stream3/live/metrics/errors";
import { AutomationInputAdmissionError } from "@stream3/live/activity-journal";
import { RequestError } from "@stream3/workflows/errors";

/** Reserved projections cannot be submitted through the generic event endpoint. */
export function checkEventAuthority(
  event: PlatformEvent,
  authority?: AccountEventAuthority,
) {
  if (
    isYoutubeSupportEvent(event.type) ||
    isYoutubeGiftEvent(event.type) ||
    isYoutubeMembershipEvent(event.type) ||
    isYoutubePollEvent(event.type) ||
    isYoutubeModeEvent(event.type) ||
    isYoutubeModerationEvent(event.type) ||
    isYoutubeChatMessageEvent(event.type) ||
    isYoutubePresenceEvent(event.type) ||
    isYoutubeNewSubscriberEvent(event.type) ||
    (event.sourceId === "youtube" &&
      isYoutubeChatMessageType(event.type) &&
      !(
        authority?.kind === "chat" && authority.authority.provider === "youtube"
      )) ||
    (event.sourceId === "youtube" && isYoutubeModerationType(event.type)) ||
    (event.sourceId === "youtube" && isYoutubeModeType(event.type)) ||
    (event.sourceId === "youtube" && event.type === "pollEvent") ||
    isYoutubeBroadcastEvent(event.type) ||
    isTwitchConnectionEvent(event.type) ||
    isTwitchBotEvent(event.type) ||
    isTwitchEmoteEvent(event.type) ||
    isTwitchSubCounterRolloverEvent(event.type) ||
    isTwitchPyramidEvent(event.type) ||
    event.type === "user.whisper.message" ||
    event.type === "stream3.twitch.bot.whisper.received" ||
    event.type === "stream3.twitch.chat.message"
  )
    throw new RequestError(
      "This event requires its authenticated account intake",
      403,
    );
}

// Only trusted admission diagnostics may escape the persistence boundary.
export const metricAdmissionError = (error: MetricsError) =>
  error.admissionReason
    ? new AutomationInputAdmissionError(error.admissionReason, error.message)
    : error;
