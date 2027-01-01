import {
  type YoutubeKnownUser,
  type YoutubePresenceUser,
} from "@stream3/contracts";
import type { YoutubeChatMessageSelectedPayload } from "./youtube-chat-message-events";
import { youtubeEventAuthorId } from "./youtube-event-fields";

/** Only an authenticated text message with a known sender can establish user activity. */
export function projectYoutubeObservedUser(
  payload: YoutubeChatMessageSelectedPayload,
): YoutubeKnownUser | undefined {
  const id = youtubeEventAuthorId(payload);
  if (id === undefined) return;
  const author = payload.authorDetails;
  const role =
    author?.isChatOwner === true
      ? 4
      : author?.isChatOwner === false && author.isChatModerator === true
        ? 3
        : author?.isChatOwner === false && author.isChatModerator === false
          ? 1
          : undefined;
  return {
    platform: "youtube",
    id,
    ...(author?.displayName === undefined ? {} : { name: author.displayName }),
    ...(role === undefined ? {} : { role }),
    ...(author?.isChatSponsor === undefined
      ? {}
      : { isSponsor: author.isChatSponsor }),
  };
}
/** Membership means current sponsor status observed at last activity, not ever-member history. */
export function projectYoutubePresenceUsers(
  users: readonly Omit<YoutubeKnownUser, "platform">[],
): YoutubePresenceUser[] {
  return users.map((user) => ({
    id: user.id,
    ...(user.name === undefined ? {} : { display: user.name }),
    ...(user.role === undefined ? {} : { role: user.role }),
    ...(user.isSponsor === undefined ? {} : { isSubscribed: user.isSponsor }),
  }));
}
