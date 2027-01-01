import type {
  AutomationInput,
  AutomationCoreOperation,
  OwnerMessageReference,
  ChatMessage,
} from "@stream3/contracts";
import type { ChatFeed } from "../chat/service.ts";
import * as Effect from "effect/Effect";

type DeleteMessage = Extract<
  AutomationCoreOperation,
  { type: "delete-message" }
>;
type Status =
  | "unavailable"
  | "exempt"
  | "deleted"
  | "already-deleted"
  | "insufficient-role"
  | "rejected"
  | "uncertain"
  | "pending";
type Dispatch = (
  target: ChatMessage,
  accountId: string,
  current: () => boolean,
  signal: AbortSignal,
  botId?: string,
) => Promise<Status>;

/** The script never supplies a target ID. Authority follows the host input or
 * the owner's confirmed selection, and expires when the chat session changes. */
export function messageDeletion(
  chat: Pick<
    ChatFeed,
    "authorizedMessage" | "moderate" | "wasDeleted" | "latestAuthorMessage"
  >,
  dispatch: Dispatch,
  clock: () => number = Date.now,
) {
  const pending = new Set<string>();
  return (
    operation: DeleteMessage,
    input: AutomationInput,
    selected?: OwnerMessageReference,
  ) =>
    Effect.promise(async (signal): Promise<{ status: Status }> => {
      const { platform, accountId, channelId } = operation;
      const messageId = selected?.messageId ?? input.fields.message_id;
      if (
        typeof messageId !== "string" ||
        !messageId.trim() ||
        messageId.length > 512 ||
        /\p{Cc}/u.test(messageId) ||
        (platform !== "youtube" && /[\s/]/u.test(messageId)) ||
        (platform === "twitch" &&
          !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(messageId))
      )
        return { status: "unavailable" };
      const id = platform + ":" + channelId + ":" + messageId;
      if (
        selected
          ? selected.id !== id ||
            selected.accountId !== accountId ||
            selected.provider !== platform ||
            selected.channelId !== channelId
          : input.type !== "chat" ||
            input.source !== platform ||
            input.event !== "command" ||
            input.id !== id ||
            input.fields.channel_id !== channelId
      )
        return { status: "unavailable" };
      if (chat.wasDeleted(id)) return { status: "already-deleted" };
      if (pending.has(id)) return { status: "pending" };
      const resolve = () =>
        chat.authorizedMessage(platform, channelId, messageId);
      const entry = resolve();
      if (
        !entry ||
        entry.reference.accountId !== accountId ||
        entry.message.id !== id ||
        entry.message.authorId !== (selected?.authorId ?? input.userId) ||
        (selected && selected.token !== entry.reference.token)
      )
        return { status: "unavailable" };
      const exempt = (message: ChatMessage) =>
        !message.authorId ||
        message.authorId === accountId ||
        message.authorId === operation.botId ||
        operation.exemptUserIds?.includes(message.authorId) ||
        message.badges.some((badge) =>
          ["owner", "broadcaster", "moderator", "staff"].includes(
            (badge.kind ?? badge.label).toLowerCase(),
          ),
        );
      if (
        exempt(entry.message) ||
        exempt(chat.latestAuthorMessage(entry.message))
      )
        return { status: "exempt" };
      const current = () => {
        const fresh = resolve();
        return (
          fresh?.reference.token === entry.reference.token &&
          clock() -
            Math.min(fresh.message.timestamp, fresh.message.receivedAt) <=
            60000 &&
          !exempt(fresh.message) &&
          !exempt(chat.latestAuthorMessage(fresh.message))
        );
      };
      if (!current() || pending.size >= 100) return { status: "unavailable" };
      pending.add(id);
      try {
        const status = await dispatch(
          entry.message,
          accountId,
          current,
          signal,
          operation.botId,
        );
        if ((status === "deleted" || status === "already-deleted") && current())
          chat.moderate({ platform, channelId, messageId });
        return { status };
      } catch {
        return { status: "uncertain" };
      } finally {
        pending.delete(id);
      }
    });
}
