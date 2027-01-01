import {
  selectChatWindow,
  type ChatMessage,
  type ChatWindow,
  type EmoteProvider,
} from "@stream3/contracts";
import type { ChatFeed } from "./service.ts";
import type { ProviderEmotes } from "./emotes.ts";
import { componentChat } from "./component.ts";

/** Identical windows across Browser Sources share filtering and decoration. */
export function chatProjection(
  feed: ChatFeed,
  emotes: ProviderEmotes,
  now = Date.now,
) {
  let messages: ChatMessage[] | undefined;
  let second = 0;
  const cache = new Map<string, ChatMessage[]>();
  const unsubscribe = emotes.subscribe(() => cache.clear());
  const empty = {};
  const latest = new WeakMap<
    ChatMessage,
    { id: string; name: string; author: string; text: string }
  >();
  return {
    // YouTube identifies a live chat separately from its connected account.
    // Channel IDs and display-only events are never account authority.
    latest(provider: ChatMessage["platform"], accountId: string | undefined) {
      if (!accountId) return empty;
      const line = feed
        .ownerMessages()
        .findLast(
          ({ reference }) =>
            reference.provider === provider &&
            reference.accountId === accountId,
        )?.message;
      if (!line) return empty;
      let value = latest.get(line);
      if (!value) {
        value = {
          id: line.id,
          author: line.author,
          name: line.author,
          text: line.fragments.map((f) => f.text).join(""),
        };
        latest.set(line, value);
      }
      return value;
    },
    component: componentChat(feed, emotes),
    read(
      windows: readonly ChatWindow[],
      providers: readonly EmoteProvider[],
      channels: Record<string, string>,
    ) {
      const next = feed.snapshot(),
        time = Math.floor(now() / 1000) * 1000;
      if (messages !== next || second !== time) {
        cache.clear();
        messages = next;
        second = time;
      }
      const key = JSON.stringify([windows, providers, channels]);
      let value = cache.get(key);
      if (!value) {
        value = emotes.decorate(
          selectChatWindow(next, windows, time),
          providers,
          channels,
          Math.max(12, ...windows.map((window) => window.emoteSize)),
        );
        if (cache.size >= 128) cache.delete(cache.keys().next().value!);
        cache.set(key, value);
      }
      return value;
    },
    close() {
      unsubscribe();
      cache.clear();
    },
  };
}
