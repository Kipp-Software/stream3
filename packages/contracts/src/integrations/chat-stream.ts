import type { Overlay, OverlayLayer } from "../index";
import { layerVisible } from "../editor/groups";
import {
  type ExternalChatRow,
  chatPlatforms,
  defaultChatSettings,
  visibleChatMessages,
  type ChatMessage,
  type ChatPlatform,
} from "./chat";

export type ChatWindow = {
  platforms: ChatPlatform[];
  externalSources?: readonly string[];
  maxMessages: number;
  lifetimeSeconds: number;
  emoteSize: number;
};
/** Rendering has a per-output budget, independent of the incoming message rate. */
export const chatRowBudget = 800;
export const chatAnimationBudget = 200;
/** Prefer current messages when distributing expensive animation work. */
export function chatAnimations(
  messages: readonly ChatMessage[],
  direction: "top" | "bottom",
  budget: number,
) {
  const allocations = new Map<string, number>();
  const newestFirst = direction === "top" ? messages : [...messages].reverse();
  for (const message of newestFirst) {
    const images = message.fragments.filter(
      (fragment) => fragment.image || fragment.staticImage || fragment.emotes,
    ).length;
    const count = Math.min(images, budget);
    allocations.set(message.id, count);
    budget -= count;
  }
  return allocations;
}
export function budgetChatLayers(overlay: Overlay): readonly OverlayLayer[] {
  const limits = new Map<string, number>();
  for (const layer of overlay.layers) {
    if (layer.kind !== "chat" || !layerVisible(overlay, layer)) continue;
    const settings = { ...defaultChatSettings(), ...layer.chat };
    // Incoming bursts can move the track by many rows before it settles. A
    // viewport-sized window trims messages that are still visibly scrolling.
    // Retain the configured history, subject only to the shared output budget.
    limits.set(layer.id, settings.maxMessages);
  }
  const total = [...limits.values()].reduce((sum, count) => sum + count, 0);
  const share = Math.min(1, chatRowBudget / total);
  let changed = false;
  const layers = overlay.layers.map((layer) => {
    const count = limits.get(layer.id);
    if (count === undefined || layer.kind !== "chat") return layer;
    const maxMessages = Math.max(1, Math.floor(count * share));
    if (maxMessages === (layer.chat?.maxMessages ?? 50)) return layer;
    changed = true;
    return {
      ...layer,
      chat: { ...defaultChatSettings(), ...layer.chat, maxMessages },
    };
  });
  return changed ? layers : overlay.layers;
}
/** Project the union of the visible layers' combined native and external windows. */
export function selectMixedChatWindows(
  windows: readonly ChatWindow[],
  native: ChatMessage[],
  history: readonly ExternalChatRow[],
  now: number,
) {
  const nativeIds = new Set<string>();
  const externalIds = new Set<string>();
  for (const window of windows) {
    const messages = visibleChatMessages(
      native,
      { ...defaultChatSettings(), ...window, direction: "bottom" },
      now,
    );
    if (!window.externalSources?.length) {
      for (const message of messages) nativeIds.add(message.id);
      continue;
    }
    const external: ExternalChatRow[] = [];
    for (
      let i = history.length - 1;
      i >= 0 && external.length < window.maxMessages;
      i--
    ) {
      const row = history[i];
      if (
        window.lifetimeSeconds &&
        now - row.timestamp >= window.lifetimeSeconds * 1000
      )
        break;
      if (window.externalSources.includes(row.source)) external.push(row);
    }
    const visible = [...messages, ...external.reverse()]
      .sort((a, b) => a.timestamp - b.timestamp)
      .slice(-window.maxMessages);
    for (const row of visible) {
      if ("body" in row) externalIds.add(row.id);
      else nativeIds.add(row.id);
    }
  }
  return {
    messages: native.filter((row) => nativeIds.has(row.id)),
    external: history
      .filter((row) => externalIds.has(row.id))
      .slice(-chatRowBudget),
  };
}
export function overlayChatWindows(overlay?: Overlay | null): ChatWindow[] {
  if (!overlay) return [];
  return budgetChatLayers(overlay)
    .filter((layer) => layer.kind === "chat" && layerVisible(overlay, layer))
    .map((layer) => {
      const settings = { ...defaultChatSettings(), ...layer.chat };
      return {
        platforms: [...settings.platforms],
        ...(settings.externalSources?.length
          ? { externalSources: settings.externalSources }
          : {}),
        maxMessages: settings.maxMessages,
        lifetimeSeconds: settings.lifetimeSeconds,
        emoteSize: settings.emoteSize,
      };
    });
}
/** Draft subscriptions repeat a small source catalog across up to 80 layers. */
export function encodeChatWindows(windows: readonly ChatWindow[]): string {
  const sources = [
    ...new Set(windows.flatMap((window) => window.externalSources ?? [])),
  ];
  if (!sources.length) return JSON.stringify(windows);
  if (sources.length > 32)
    throw new Error("Chat windows exceed the host source limit");
  const indexes = new Map(sources.map((source, index) => [source, index]));
  return JSON.stringify({
    sources,
    windows: windows.map((window) => [
      window.platforms,
      window.maxMessages,
      window.lifetimeSeconds,
      window.emoteSize,
      (window.externalSources ?? []).reduce(
        (mask, source) => mask | (1 << indexes.get(source)!),
        0,
      ) >>> 0,
    ]),
  });
}

export function decodeChatWindows(value: unknown): ChatWindow[] {
  if (Array.isArray(value)) return parseChatWindows(value);
  if (
    !value ||
    typeof value !== "object" ||
    !("sources" in value) ||
    !("windows" in value)
  )
    throw new Error("Invalid chat window request");
  const { sources, windows } = value;
  if (
    !Array.isArray(sources) ||
    sources.length > 32 ||
    sources.some((id) => typeof id !== "string" || !id || id.length > 100) ||
    !Array.isArray(windows) ||
    windows.length > 80
  )
    throw new Error("Invalid chat window catalog");
  return parseChatWindows(
    windows.map((row) => {
      if (!Array.isArray(row) || row.length !== 5)
        throw new Error("Invalid chat window");
      const [platforms, maxMessages, lifetimeSeconds, emoteSize, mask] = row;
      if (!Number.isInteger(mask) || mask < 0 || mask >= 2 ** sources.length)
        throw new Error("Invalid chat source selection");
      return {
        platforms,
        maxMessages,
        lifetimeSeconds,
        emoteSize,
        externalSources: sources.filter(
          (_, index) => (mask & (1 << index)) !== 0,
        ),
      };
    }),
  );
}

export function parseChatWindows(value: unknown): ChatWindow[] {
  if (!Array.isArray(value) || value.length > 200)
    throw new Error("Invalid chat windows");
  return value.map((window) => {
    if (
      !window ||
      !Array.isArray(window.platforms) ||
      (!window.platforms.length && !window.externalSources?.length) ||
      window.platforms.length > 3 ||
      new Set(window.platforms).size !== window.platforms.length ||
      window.platforms.some(
        (platform: any) => !chatPlatforms.includes(platform),
      )
    )
      throw new Error("Invalid chat platforms");
    if (
      window.externalSources !== undefined &&
      (!Array.isArray(window.externalSources) ||
        window.externalSources.length > 64 ||
        window.externalSources.some(
          (id: unknown) => typeof id !== "string" || !id || id.length > 100,
        ))
    )
      throw new Error("Invalid external chat sources");
    for (const [key, min, max] of [
      ["maxMessages", 1, 100],
      ["lifetimeSeconds", 0, 3600],
      ["emoteSize", 12, 128],
    ] as const)
      if (
        !Number.isInteger(window[key]) ||
        window[key] < min ||
        window[key] > max
      )
        throw new Error("Invalid chat window settings");
    return {
      platforms: window.platforms,
      ...(window.externalSources?.length
        ? { externalSources: window.externalSources }
        : {}),
      maxMessages: window.maxMessages,
      lifetimeSeconds: window.lifetimeSeconds,
      emoteSize: window.emoteSize,
    };
  });
}
/** Union each layer's actual window: a fast Twitch feed cannot crowd out a separate YouTube layer. */
export function selectChatWindow(
  messages: ChatMessage[],
  windows: readonly ChatWindow[],
  now: number,
): ChatMessage[] {
  const selected = new Set<string>();
  for (const window of windows)
    for (const message of visibleChatMessages(
      messages,
      { ...defaultChatSettings(), ...window },
      now,
    ))
      selected.add(message.id);
  return messages.filter((message) => selected.has(message.id));
}
export type ChatWindowPacket<Row> =
  | { type: "snapshot"; messages: Row[] }
  | {
      type: "delta";
      upsert: Row[];
      remove: string[];
      order?: string[];
    };

export type ChatStreamPacket = ChatWindowPacket<ChatMessage> & {
  external?: ChatWindowPacket<ExternalChatRow>;
};

/** Keep unchanged object identities so message rows can skip rendering. */
export function applyChatPacket<Row extends { id: string; timestamp: number }>(
  previous: Row[],
  packet: ChatWindowPacket<Row>,
  limit = 200,
): Row[] {
  if (packet.type === "snapshot") return packet.messages.slice(-limit);
  if (!packet.upsert.length && !packet.remove.length && !packet.order)
    return previous;
  const removed = new Set(packet.remove);
  const messages = new Map(
    previous
      .filter((message) => !removed.has(message.id))
      .map((message) => [message.id, message]),
  );
  for (const message of packet.upsert) messages.set(message.id, message);
  const result = [...messages.values()];
  if (packet.order) {
    const rank = new Map(packet.order.map((id, index) => [id, index]));
    result.sort(
      (a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity),
    );
  } else result.sort((a, b) => a.timestamp - b.timestamp);
  return result.slice(-limit);
}
