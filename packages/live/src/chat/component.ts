import type {
  ChatMessage,
  EmoteProvider,
  PluginSource,
  PluginJson,
} from "@stream3/contracts";
import { randomUUID } from "node:crypto";
import type { ChatFeed } from "./service.ts";
import type { ProviderEmotes } from "./emotes.ts";

type Source = Extract<PluginSource, { kind: "connected" }>;
function image(url?: string) {
  return url && /^\/chat-assets\/[a-f0-9]{64}$/.test(url) ? url : "";
}

/** A display projection, never a copy of authority, quoted text, or raw provider payloads.
 * Keep a decorated owner selection inside the automation value budget too. */
export function componentChatMessage(message: ChatMessage) {
  const fragments = message.fragments.slice(0, 48).map((fragment) => {
    const [provider, art] = Object.entries(fragment.emotes ?? {})[0] ?? [];
    const src = image(fragment.image) || image(art?.image);
    return {
      text: fragment.text,
      ...(src ? { image: src } : {}),
      ...(src && provider ? { provider } : {}),
      ...(fragment.suffix ? { suffix: fragment.suffix } : {}),
      ...(fragment.size ? { size: fragment.size } : {}),
    };
  });
  if (message.fragments.length > 48)
    fragments.push({
      text: message.fragments
        .slice(48)
        .map((f) => f.text)
        .join(""),
    });
  return {
    id: message.id,
    provider: message.platform,
    author: message.author,
    username: message.username ?? "",
    text: message.fragments.map((f) => f.text).join(""),
    timestamp: message.timestamp,
    ...(message.replyTo ? { replyTo: message.replyTo } : {}),
    ...(message.color ? { color: message.color } : {}),
    ...(message.namePaint
      ? {
          namePaint: {
            ...message.namePaint,
            layers: message.namePaint.layers.map((l) =>
              "stops" in l ? { ...l, stops: [...l.stops] } : l,
            ),
            shadows: [...message.namePaint.shadows],
          },
        }
      : {}),
    badges: message.badges.slice(0, 8).map((b) => ({
      label: b.label,
      ...(image(b.image) ? { image: b.image! } : {}),
    })),
    fragments,
  };
}

function nodes(value: PluginJson): number {
  if (!value || typeof value !== "object") return 1;
  let count = 1;
  for (const entry of Object.values(value)) count += nodes(entry);
  return count;
}

/** Bound the whole resynchronization page, even when every line contains animated emotes.
 * The current ID set retains moderation visibility for queued highlights beyond the page. */
export function componentChat(
  feed: ChatFeed,
  emotes: Pick<ProviderEmotes, "decorate">,
) {
  type Row = ReturnType<typeof componentChatMessage>;
  type Page = {
    cursor: string;
    messages: Row[];
    retainedIds: string[];
    trimmed: boolean;
  };
  const pages = new Map<string, { rows: ChatMessage[]; page: Page }>();
  const projected = new WeakMap<
    ChatMessage,
    { row: Row; nodes: number; bytes: number }
  >();
  return (
    source: Source,
    accountId: string | undefined,
    inputs: number,
  ): Page => {
    if (!accountId)
      return { cursor: "", messages: [], retainedIds: [], trimmed: false };
    const providers: readonly EmoteProvider[] = source.emotes ?? [];
    // YouTube's live chat ID is not the connected account ID. Use the captured
    // account authority, and recheck it on every delivery, including reconnects.
    const authorized = feed
      .ownerMessages()
      .filter(
        ({ reference }) =>
          reference.provider === source.provider &&
          reference.accountId === accountId,
      )
      .map(({ message }) => message);
    const count = source.window!;
    const past = authorized.slice(0, -count);
    const rows = [
      ...past,
      ...emotes.decorate(
        authorized.slice(-count),
        providers,
        { [source.provider]: accountId },
        32,
        source.namePaint,
      ),
    ];
    const key = JSON.stringify([
      source.provider,
      accountId,
      providers,
      source.namePaint,
      count,
      inputs,
    ]);
    const cached = pages.get(key);
    if (
      cached &&
      cached.rows.length === rows.length &&
      rows.every((item, i) => item === cached.rows[i])
    )
      return cached.page;
    const page: Page = {
      cursor: randomUUID(),
      messages: [],
      retainedIds: [],
      trimmed: false,
    };
    let remainingNodes = Math.floor(3800 / inputs),
      bytes = Math.floor(237000 / inputs);
    for (let i = rows.length - 1; i >= 0; i--) {
      const message = rows[i];
      const idCost = Buffer.byteLength(JSON.stringify(message.id)) + 1;
      if (i >= rows.length - count) {
        let item = projected.get(message);
        if (!item) {
          const row = componentChatMessage(message);
          item = {
            row,
            nodes: nodes(row),
            bytes: Buffer.byteLength(JSON.stringify(row)) + 28,
          };
          projected.set(message, item);
        }
        if (
          (remainingNodes -= item.nodes) < 1 ||
          (bytes -= item.bytes) < idCost
        )
          break;
        page.messages.unshift(item.row);
      }
      if (--remainingNodes < 0 || (bytes -= idCost) < 0) break;
      page.retainedIds.unshift(message.id);
    }
    page.trimmed =
      page.messages.length < Math.min(count, rows.length) ||
      page.retainedIds.length < rows.length;
    if (pages.size >= 48) pages.delete(pages.keys().next().value!);
    pages.set(key, { rows, page });
    return page;
  };
}
