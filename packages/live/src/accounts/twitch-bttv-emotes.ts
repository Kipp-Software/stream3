import { providerEndpoint } from "@stream3/providers/testing-transport";
import { randomUUID } from "node:crypto";
import WebSocket from "ws";
import * as Schema from "effect/Schema";
import { TwitchEmoteChangeSchema } from "@stream3/contracts";
import {
  emoteAbortable,
  readPublicEmoteJson,
  type ChannelEmoteChange,
  type ChannelEmoteObserverHooks,
} from "./emote-observer.ts";

const id = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{1,100}$/));
const member = Schema.Struct({
  id,
  code: Schema.String.check(Schema.isBetweenLength(1, 100)),
});
const catalog = Schema.Struct({
  channelEmotes: Schema.Array(member).check(Schema.isMaxLength(2000)),
  sharedEmotes: Schema.Array(member).check(Schema.isMaxLength(2000)),
});
type Member = { id: string; name: string; imageUrl: string };
function project(value: Schema.Schema.Type<typeof member>): Member {
  const selected = Schema.decodeUnknownSync(TwitchEmoteChangeSchema)({
    emote_provider: "bttv",
    emote_id: value.id,
    emote: value.code,
    imageUrl: `https://cdn.betterttv.net/emote/${value.id}/3x`,
  });
  return {
    id: selected.emote_id,
    name: selected.emote,
    imageUrl: selected.imageUrl,
  };
}
export function projectBttvEmoteCatalog(value: unknown): Map<string, Member> {
  const wire = Schema.decodeUnknownSync(catalog)(value);
  const members = [...wire.channelEmotes, ...wire.sharedEmotes];
  if (members.length > 2000)
    throw Error("BTTV complete membership exceeds 2000 emotes.");
  const result = new Map<string, Member>();
  for (const entry of members) {
    if (result.has(entry.id))
      throw Error("BTTV catalog contains duplicate emote IDs.");
    result.set(entry.id, project(entry));
  }
  return result;
}
const envelope = Schema.Struct({
  name: Schema.String.check(Schema.isBetweenLength(1, 100)),
  data: Schema.Unknown,
});
const create = Schema.Struct({ channel: Schema.String, emote: member });
const remove = Schema.Struct({ channel: Schema.String, emoteId: id });
function transition(
  raw: unknown,
  accountId: string,
  current: ReadonlyMap<string, Member>,
) {
  const event = Schema.decodeUnknownSync(envelope)(raw);
  if (!["emote_create", "emote_delete", "emote_update"].includes(event.name))
    return { next: current, changes: [] };
  const wire =
    event.name === "emote_delete"
      ? Schema.decodeUnknownSync(remove)(event.data)
      : Schema.decodeUnknownSync(create)(event.data);
  if (wire.channel !== `twitch:${accountId}`)
    return { next: current, changes: [] };
  const next = new Map(current);
  const changes: ChannelEmoteChange[] = [];
  if ("emoteId" in wire) {
    const previous = current.get(wire.emoteId);
    if (!previous)
      throw Error(
        "BTTV removal has no retained membership; rebaseline required.",
      );
    next.delete(wire.emoteId);
    changes.push({ action: "removed", ...previous });
  } else {
    const selected = project(wire.emote);
    const previous = current.get(selected.id);
    if (event.name === "emote_update" && !previous)
      throw Error("BTTV rename has no retained membership.");
    if (!previous) changes.push({ action: "added", ...selected });
    next.set(selected.id, selected);
    if (next.size > 2000) throw Error("BTTV membership exceeds 2000 emotes.");
  }
  return { next, changes };
}
async function observe(
  hooks: ChannelEmoteObserverHooks,
  signal: AbortSignal,
  options: {
    fetcher?: typeof fetch;
    socket?: (url: string) => WebSocket;
    now?: () => number;
  },
) {
  const baseline = await readPublicEmoteJson(
    `https://api.betterttv.net/3/cached/users/twitch/${encodeURIComponent(hooks.accountId)}`,
    signal,
    options.fetcher,
  );
  let membership: ReadonlyMap<string, Member> =
    baseline.status === 404
      ? new Map()
      : projectBttvEmoteCatalog(baseline.body);
  if (signal.aborted) return;
  const socket = (
    options.socket ??
    ((url) => new WebSocket(providerEndpoint(url), { maxPayload: 1024 * 1024 }))
  )("wss://sockets.betterttv.net/ws");
  const epoch = randomUUID();
  let sequence = 0,
    ended = false,
    working = false,
    bytes = 0;
  const queue: {
    text: string;
    bytes: number;
    sequence: number;
    observedAt: number;
  }[] = [];
  await new Promise<void>((resolve, reject) => {
    const finish = (error?: Error) => {
      if (ended) return;
      ended = true;
      clearTimeout(connectTimer);
      clearInterval(pingTimer);
      signal.removeEventListener("abort", abort);
      socket.terminate();
      queue.length = 0;
      if (error) reject(error);
      else resolve();
    };
    const abort = () => finish();
    const connectTimer = setTimeout(
      () => finish(Error("BTTV connection deadline exceeded.")),
      10000,
    );
    let alive = true;
    const pingTimer = setInterval(() => {
      if (socket.readyState !== WebSocket.OPEN) return;
      if (!alive) {
        finish(Error("BTTV heartbeat lost."));
        return;
      }
      alive = false;
      socket.ping();
    }, 30000);
    socket.on("pong", () => {
      alive = true;
    });
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) {
      finish();
      return;
    }
    const drain = async () => {
      if (working) return;
      working = true;
      try {
        while (!ended && queue.length) {
          const frame = queue.shift()!;
          const projected = transition(
            JSON.parse(frame.text),
            hooks.accountId,
            membership,
          );
          if (projected.changes.length)
            await emoteAbortable(signal, () =>
              hooks.accept(projected.changes, {
                epoch,
                sequence: frame.sequence,
                observedAt: frame.observedAt,
                isCurrent: () => !ended && !signal.aborted,
              }),
            );
          if (ended || signal.aborted) return;
          membership = projected.next;
          hooks.snapshot?.(membership);
          bytes -= frame.bytes;
        }
      } catch (error) {
        finish(
          error instanceof Error ? error : Error("Invalid BTTV observation."),
        );
      } finally {
        working = false;
      }
    };
    socket.on("open", () => {
      if (ended) return;
      clearTimeout(connectTimer);
      socket.send(
        JSON.stringify({
          name: "join_channel",
          data: { name: `twitch:${hooks.accountId}` },
        }),
      );
      hooks.snapshot?.(membership);
      hooks.health(
        "observing",
        "Observing new deliveries; startup and reconnect intervals are not replayed.",
      );
    });
    socket.on("message", (data, binary) => {
      if (ended) return;
      const text = (
        Array.isArray(data)
          ? Buffer.concat(data)
          : Buffer.isBuffer(data)
            ? data
            : Buffer.from(data)
      ).toString("utf8");
      const size = Buffer.byteLength(text);
      if (
        binary ||
        size > 1024 * 1024 ||
        queue.length + (working ? 1 : 0) >= 256 ||
        bytes + size > 8 * 1024 * 1024
      ) {
        finish(Error("BTTV observation buffer exceeded its bounds."));
        return;
      }
      bytes += size;
      queue.push({
        text,
        bytes: size,
        sequence: ++sequence,
        observedAt: (options.now ?? Date.now)(),
      });
      void drain();
    });
    socket.on("close", () =>
      finish(Error("BTTV connection lost; observations may be missing.")),
    );
    socket.on("error", () => finish(Error("BTTV connection failed.")));
  });
}
export async function runTwitchBttvEmotes(
  hooks: ChannelEmoteObserverHooks,
  signal: AbortSignal,
  options: {
    fetcher?: typeof fetch;
    socket?: (url: string) => WebSocket;
    now?: () => number;
    retryMs?: number;
  } = {},
) {
  while (!signal.aborted) {
    hooks.health(
      "connecting",
      "Establishing a complete baseline; changes during startup cannot be recovered.",
    );
    try {
      await observe(hooks, signal, options);
    } catch (error) {
      if (!signal.aborted)
        hooks.health(
          "gap",
          error instanceof Error
            ? error.message
            : "BTTV observations unavailable.",
        );
    }
    if (signal.aborted) return;
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        signal.removeEventListener("abort", done);
        resolve();
      };
      const timer = setTimeout(done, options.retryMs ?? 5000);
      signal.addEventListener("abort", done, { once: true });
      if (signal.aborted) done();
    });
  }
}
