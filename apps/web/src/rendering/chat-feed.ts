import { livePeer } from "@stream3/client";
import { useMemo, useSyncExternalStore } from "react";
import {
  applyChatPacket,
  chatRowBudget,
  encodeChatWindows,
  type ExternalChatRow,
  emoteProviders,
  type ChatWindow,
  type EmoteProvider,
  type ChatMessage,
  type ChatStreamPacket,
} from "@stream3/contracts";

type Feed = {
  external: ExternalChatRow[];
  messages: ChatMessage[];
  connected: boolean;
};
const feeds = new Map<string, ReturnType<typeof createChatFeed>>();
export function createChatFeed(
  origin: string,
  token: string,
  overlayId: string | null | undefined,
  providerKey: string,
  windowKey: string,
  externalFilter = "",
) {
  let state: Feed = { messages: [], external: [], connected: false };
  const listeners = new Set<() => void>();
  let stop: (() => void) | undefined;
  const publish = (next: Feed) => {
    state = next;
    for (const listener of listeners) listener();
  };
  const setConnected = (connected: boolean) => {
    if (connected !== state.connected) publish({ ...state, connected });
  };
  const start = () => {
    if (!token) return () => {};
    let stopped = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let unsubscribe: (() => void) | undefined;
    const failed = (error: Error) => {
      if (stopped) return;
      setConnected(false);
      if ("status" in error && (error.status === 401 || error.status === 403))
        publish({ messages: [], external: [], connected: false });
      retry = setTimeout(run, 2000);
    };
    const run = () => {
      try {
        unsubscribe = livePeer(origin || window.location.origin, token).chat(
          `providers=${providerKey}${externalFilter ? `&external=${encodeURIComponent(externalFilter)}` : ""}${overlayId ? `&overlay=${encodeURIComponent(overlayId)}` : ""}${windowKey ? `&windows=${encodeURIComponent(windowKey)}` : ""}`,
          (packet) => {
            const value = packet as ChatStreamPacket;
            if (
              !stopped &&
              value &&
              ((value.type === "snapshot" && Array.isArray(value.messages)) ||
                (value.type === "delta" &&
                  Array.isArray(value.upsert) &&
                  Array.isArray(value.remove)))
            ) {
              const messages = applyChatPacket(state.messages, value);
              const external = value.external
                ? applyChatPacket(state.external, value.external, chatRowBudget)
                : value.type === "snapshot"
                  ? []
                  : state.external;
              publish({ messages, external, connected: true });
            }
          },
          failed,
        );
      } catch (error) {
        failed(error instanceof Error ? error : new Error("Chat disconnected"));
      }
    };
    run();
    return () => {
      stopped = true;
      unsubscribe?.();
      clearTimeout(retry);
    };
  };
  return {
    getSnapshot: () => state,
    get idle() {
      return listeners.size === 0;
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      if (!stop) stop = start();
      return () => {
        listeners.delete(listener);
        if (!listeners.size) {
          stop?.();
          stop = undefined;
          setConnected(false);
        }
      };
    },
  };
}
export function useChatFeed(
  origin: string,
  token: string,
  overlayId?: string | null,
  providers: readonly EmoteProvider[] = [],
  windows?: readonly ChatWindow[],
  externalFilter = "",
) {
  const providerKey = emoteProviders
    .filter((provider) => providers.includes(provider))
    .join(",");
  const windowKey = windows === undefined ? "" : encodeChatWindows(windows);
  const feed = useMemo(() => {
    const key = JSON.stringify([
      origin,
      token,
      overlayId,
      providerKey,
      windowKey,
      externalFilter,
    ]);
    let value = feeds.get(key);
    if (!value) {
      value = createChatFeed(
        origin,
        token,
        overlayId,
        providerKey,
        windowKey,
        externalFilter,
      );
      if (feeds.size >= 128)
        for (const [id, entry] of feeds) {
          if (entry.idle) {
            feeds.delete(id);
            break;
          }
        }
      feeds.set(key, value);
    }
    return value;
  }, [origin, token, overlayId, providerKey, windowKey, externalFilter]);
  return useSyncExternalStore(
    feed.subscribe,
    feed.getSnapshot,
    feed.getSnapshot,
  );
}

export { useClock as useChatTime } from "./clock";
