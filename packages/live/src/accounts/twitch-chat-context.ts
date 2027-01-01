import * as Schema from "effect/Schema";
import {
  TwitchSharedChatBeginUpdateWireSchema,
  TwitchSharedChatEndWireSchema,
  twitchSharedChatTypes,
  type TwitchChatMessageOriginFields,
  type TwitchChatContextFacts,
} from "@stream3/contracts";

export const twitchChatContextLimits = Object.freeze({
  acknowledgements: 1024,
  acknowledgementBytes: 2 * 1024 * 1024,
  acknowledgementTtlMs: 60000,
  acknowledgementGraceMs: 250,
});
type Acknowledgement = {
  accountId: string;
  messageId: string;
  senderId: string;
  text: string;
};
/** The existing account chat worker owns these observations and their lifetime. */
export function makeTwitchChatContext(options: {
  accountId: string;
  isCurrent: () => boolean;
  ownSender: (id: string) => boolean;
  readShared: () => Promise<{ isInSharedChat: boolean }>;
  monotonic?: () => number;
  now?: () => number;
}) {
  const monotonic = options.monotonic ?? (() => performance.now());
  const now = options.now ?? Date.now;
  let closed = false;
  const current = () => !closed && options.isCurrent();
  const sent = new Map<
    string,
    Acknowledgement & { receivedAt: number; bytes: number; conflicted: boolean }
  >();
  let bytes = 0;
  let pending:
    | {
        origin: TwitchChatMessageOriginFields;
        resolve: (matched: boolean) => void;
        timer: ReturnType<typeof setTimeout>;
        deadline: number;
      }
    | undefined;
  let shared: { inSharedChat: boolean; observedAt: number } | undefined;
  let revision = 0;
  let sharedRead: Promise<void> | undefined;
  let readAttempted = false;
  function prune() {
    const at = monotonic();
    for (const [id, row] of sent) {
      if (at - row.receivedAt < twitchChatContextLimits.acknowledgementTtlMs)
        break;
      sent.delete(id);
      bytes -= row.bytes;
    }
  }
  function matches(
    origin: TwitchChatMessageOriginFields,
    deadline: number,
  ): boolean {
    const row = sent.get(origin.message_id);
    return (
      !!row &&
      !row.conflicted &&
      row.receivedAt <= deadline &&
      row.accountId === origin.broadcaster_user_id &&
      row.senderId === origin.chatter_user_id &&
      row.text === origin.message_text
    );
  }
  function settle(matched = false) {
    const value = pending;
    if (!value) return;
    pending = undefined;
    clearTimeout(value.timer);
    value.resolve(matched);
  }
  function acknowledge(value: Acknowledgement): boolean {
    if (
      !current() ||
      value.accountId !== options.accountId ||
      !value.messageId ||
      value.messageId.length > 512 ||
      !options.ownSender(value.senderId)
    )
      return false;
    prune();
    const prior = sent.get(value.messageId);
    if (prior) {
      if (prior.senderId !== value.senderId || prior.text !== value.text)
        prior.conflicted = true;
    } else {
      const size = new TextEncoder().encode(JSON.stringify(value)).byteLength;
      if (
        sent.size >= twitchChatContextLimits.acknowledgements ||
        bytes + size > twitchChatContextLimits.acknowledgementBytes
      )
        return false;
      sent.set(value.messageId, {
        ...value,
        receivedAt: monotonic(),
        bytes: size,
        conflicted: false,
      });
      bytes += size;
    }
    if (pending?.origin.message_id === value.messageId)
      settle(
        monotonic() <= pending.deadline &&
          matches(pending.origin, pending.deadline),
      );
    return true;
  }
  function internal(
    origin: TwitchChatMessageOriginFields,
    deadline: number,
  ): Promise<boolean> {
    prune();
    if (!current()) return Promise.resolve(false);
    if (matches(origin, deadline)) return Promise.resolve(true);
    const remaining = Math.min(
      twitchChatContextLimits.acknowledgementGraceMs,
      deadline - monotonic(),
    );
    if (!options.ownSender(origin.chatter_user_id) || pending || remaining <= 0)
      return Promise.resolve(false);
    return new Promise((resolve) => {
      const timer = setTimeout(() => settle(), remaining);
      pending = { origin, resolve, timer, deadline };
    });
  }
  function invalidateShared() {
    revision++;
    shared = undefined;
    readAttempted = false;
  }
  function observeShared(type: string, payload: unknown, observedAt: number) {
    if (
      !current() ||
      !twitchSharedChatTypes.some((event) => event === type) ||
      !Number.isSafeInteger(observedAt) ||
      observedAt < 0 ||
      observedAt > now() + 60000
    )
      return;
    try {
      const row =
        type === "channel.shared_chat.end"
          ? Schema.decodeUnknownSync(TwitchSharedChatEndWireSchema)(payload)
          : Schema.decodeUnknownSync(TwitchSharedChatBeginUpdateWireSchema)(
              payload,
            );
      if (row.broadcaster_user_id !== options.accountId) throw Error();
      if ("participants" in row && row.participants) {
        const ids = row.participants.map(
          (participant) => participant.broadcaster_user_id,
        );
        if (
          new Set(ids).size !== ids.length ||
          !ids.includes(options.accountId) ||
          !ids.includes(row.host_broadcaster_user_id)
        )
          throw Error();
      }
      if (shared && observedAt < shared.observedAt) return;
      revision++;
      shared = { inSharedChat: type !== "channel.shared_chat.end", observedAt };
      readAttempted = true;
    } catch {
      invalidateShared();
    }
  }
  async function readShared() {
    if (sharedRead) return sharedRead;
    if (shared || readAttempted || !current()) return;
    readAttempted = true;
    const selected = revision;
    sharedRead = (async () => {
      try {
        const result = await options.readShared();
        if (current() && selected === revision)
          shared = { inSharedChat: result.isInSharedChat, observedAt: now() };
      } catch {
        // A failed bootstrap stays unknown until a lifecycle observation or reconnect.
      }
    })().finally(() => {
      sharedRead = undefined;
    });
    return sharedRead;
  }
  async function capture(
    origin: TwitchChatMessageOriginFields,
    deadline: number,
  ): Promise<TwitchChatContextFacts> {
    if (!current() || origin.broadcaster_user_id !== options.accountId)
      return {
        internal_status: "unavailable",
        shared_chat_status: "unavailable",
      };
    const [matched] = await Promise.all([
      internal(origin, deadline),
      readShared(),
    ]);
    if (!current())
      return {
        internal_status: "unavailable",
        shared_chat_status: "unavailable",
      };
    return Object.freeze({
      ...(matched
        ? { internal_status: "matched" as const, internal: true as const }
        : { internal_status: "unavailable" as const }),
      ...(shared
        ? {
            shared_chat_status: "available" as const,
            inSharedChat: shared.inSharedChat,
            shared_chat_observed_at: new Date(shared.observedAt).toISOString(),
          }
        : { shared_chat_status: "unavailable" as const }),
    });
  }
  function close() {
    closed = true;
    sent.clear();
    bytes = 0;
    invalidateShared();
    settle();
  }
  return { acknowledge, capture, observeShared, invalidateShared, close };
}
