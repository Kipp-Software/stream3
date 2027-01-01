import {
  providerEndpoint,
  providerFetch as fetch,
} from "@stream3/providers/testing-transport";
import { randomUUID } from "node:crypto";
import WebSocket from "ws";
import * as Schema from "effect/Schema";
import { TwitchEmoteChangeSchema } from "@stream3/contracts";
import {
  readPublicEmoteJson,
  emoteAbortable,
  drainPublicEmoteReads,
  type ChannelEmoteChange,
  type ChannelEmoteObserverHooks,
} from "./emote-observer";

const id = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{1,100}$/));
const name = Schema.String.check(
  Schema.isBetweenLength(1, 100),
  Schema.makeFilter(
    (value) =>
      !/\s/u.test(value) &&
      Array.from(value).every(
        (character) =>
          character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127,
      ),
  ),
);
const member = Schema.Struct({
  id,
  name,
  data: Schema.Struct({
    id,
    host: Schema.Struct({
      url: Schema.String.check(Schema.isBetweenLength(1, 2000)),
      files: Schema.Array(
        Schema.Struct({
          name: Schema.String.check(Schema.isBetweenLength(1, 100)),
          format: Schema.String.check(Schema.isMaxLength(20)),
          width: Schema.Number.check(
            Schema.isInt(),
            Schema.isBetween({ minimum: 1, maximum: 10000 }),
          ),
          height: Schema.Number.check(
            Schema.isInt(),
            Schema.isBetween({ minimum: 1, maximum: 10000 }),
          ),
        }),
      ).check(Schema.isMaxLength(32)),
    }),
  }),
});
const members = Schema.Array(member).check(Schema.isMaxLength(2000));
const set = Schema.Struct({ id, emotes: members });
const user = Schema.Struct({
  id,
  platform: Schema.Literals(["TWITCH", "KICK"]),
  user: Schema.Struct({ id }),
  emote_set_id: Schema.NullOr(id),
});
const field = Schema.Struct({
  key: Schema.String.check(Schema.isMaxLength(100)),
  value: Schema.optional(Schema.Unknown),
  old_value: Schema.optional(Schema.Unknown),
});
const fields = Schema.Array(field).check(Schema.isMaxLength(128));
const dispatch = Schema.Struct({
  type: Schema.String.check(Schema.isMaxLength(100)),
  body: Schema.Struct({
    id,
    pushed: Schema.optional(fields),
    pulled: Schema.optional(fields),
    updated: Schema.optional(fields),
  }),
});
const envelope = Schema.Struct({
  op: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 0, maximum: 100 }),
  ),
  s: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
  ),
  d: Schema.Unknown,
});
const hello = Schema.Struct({
  session_id: id,
  heartbeat_interval: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 100, maximum: 120000 }),
  ),
});
const acknowledgement = Schema.Struct({
  command: Schema.Literal("SUBSCRIBE"),
  data: Schema.Struct({
    type: Schema.String,
    condition: Schema.Struct({ object_id: id }),
  }),
});
type Member = { id: string; name: string; imageUrl: string };
function decodeMember(value: unknown): Member {
  const row = Schema.decodeUnknownSync(member)(value);
  if (row.id !== row.data.id)
    throw new Error("7TV emote metadata identity mismatch");
  const host = row.data.host;
  const base = host.url.startsWith("//") ? `https:${host.url}` : host.url;
  const url = new URL(base);
  if (
    url.search ||
    url.hash ||
    !url.pathname.startsWith("/emote/") ||
    base.includes("\\")
  )
    throw new Error("Unsafe 7TV asset path");
  const files = host.files.filter((file) => file.format === "WEBP");
  if (
    new Set(files.map((file) => file.name)).size !== files.length ||
    files.some((file) => !/^[A-Za-z0-9_-]+\.webp$/.test(file.name))
  )
    throw new Error("Invalid 7TV image files");
  const file =
    files.find((file) => file.name === "4x.webp") ??
    files.toSorted(
      (a, b) =>
        b.height - a.height ||
        b.width - a.width ||
        a.name.localeCompare(b.name),
    )[0];
  if (!file) throw new Error("7TV emote has no declared WEBP image");
  const imageUrl = `${base.replace(/\/$/, "")}/${file.name}`;
  Schema.decodeUnknownSync(TwitchEmoteChangeSchema)({
    emote_provider: "7tv",
    emote_id: row.id,
    emote: row.name,
    imageUrl,
  });
  return { id: row.id, name: row.name, imageUrl };
}
type Membership = ReadonlyMap<string, Member>;

function membership(value: unknown): Map<string, Member> {
  const rows = Schema.decodeUnknownSync(members)(value);
  const result = new Map(rows.map((row) => [row.id, decodeMember(row)]));
  if (result.size !== rows.length)
    throw new Error("Duplicate 7TV emote identity");
  return result;
}

/** Complete selected membership only; unrelated provider metadata is not retained. */
export function projectSevenTVEmoteSet(value: unknown, expectedId: string) {
  const row = Schema.decodeUnknownSync(set)(value);
  if (row.id !== expectedId) throw new Error("7TV emote set identity changed");
  return membership(row.emotes);
}

function change(
  action: ChannelEmoteChange["action"],
  value: Member,
): ChannelEmoteChange {
  return {
    action,
    id: value.id,
    name: value.name,
    imageUrl: value.imageUrl,
  };
}

/** The prospective state is applied only after the entire selected batch commits. */
export function projectSevenTVEmoteChanges(
  value: unknown,
  expectedId: string,
  prior: Membership,
) {
  const event = Schema.decodeUnknownSync(dispatch)(value);
  if (event.type !== "emote_set.update" || event.body.id !== expectedId)
    throw new Error("Unexpected 7TV emote set dispatch");
  const next = new Map(prior);
  const changes: ChannelEmoteChange[] = [];
  const touched = new Set<string>();
  const claim = (memberId: string) => {
    if (touched.has(memberId))
      throw new Error("Ambiguous 7TV membership changes");
    touched.add(memberId);
  };
  for (const entry of event.body.pushed ?? []) {
    if (entry.key !== "emotes") continue;
    const row = decodeMember(entry.value);
    claim(row.id);
    const old = next.get(row.id);
    if (old && (old.name !== row.name || old.imageUrl !== row.imageUrl))
      throw new Error("Conflicting 7TV emote addition");
    if (!old) {
      next.set(row.id, row);
      changes.push(change("added", row));
    }
  }
  for (const entry of event.body.updated ?? []) {
    if (entry.key !== "emotes") continue;
    const row = decodeMember(entry.value);
    claim(row.id);
    if (!next.has(row.id)) throw new Error("Unknown 7TV emote rename");
    next.set(row.id, row);
  }
  for (const entry of event.body.pulled ?? []) {
    if (entry.key !== "emotes") continue;
    const row = Schema.decodeUnknownSync(Schema.Struct({ id }))(
      entry.old_value,
    );
    claim(row.id);
    const old = next.get(row.id);
    if (!old) throw new Error("Unknown 7TV emote removal");
    next.delete(row.id);
    changes.push(change("removed", old));
  }
  if (next.size > 2000 || changes.length > 100)
    throw new Error("7TV membership capacity exceeded");
  return { next, changes };
}

type Options = {
  fetcher?: typeof fetch;
  socket?: (url: string) => WebSocket;
  now?: () => number;
  retryMs?: number;
};

function delay(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
    if (signal.aborted) done();
  });
}

async function observeResource(
  selected: Schema.Schema.Type<typeof user>,
  hooks: ChannelEmoteObserverHooks,
  signal: AbortSignal,
  options: Options,
  read: (
    url: string,
    signal: AbortSignal,
  ) => Promise<{ status: 200 | 404; body: unknown }>,
) {
  const setId = selected.emote_set_id;
  let state: Membership = new Map();
  if (setId !== null) {
    const baseline = await read(
      `https://7tv.io/v3/emote-sets/${encodeURIComponent(setId)}`,
      signal,
    );
    if (baseline.status !== 200)
      throw new Error("7TV selected emote set unavailable");
    state = projectSevenTVEmoteSet(baseline.body, setId);
  }
  if (signal.aborted) return;
  // Baseline-before-subscribe deliberately does not claim coverage of this interval.
  hooks.health(
    "gap",
    "7TV baseline established; changes before subscription are unavailable",
  );
  const epoch = randomUUID();
  const socket =
    options.socket?.("wss://events.7tv.io/v3") ??
    new WebSocket(providerEndpoint("wss://events.7tv.io/v3"), {
      maxPayload: 1024 * 1024,
    });
  await new Promise<void>((resolve, reject) => {
    let ended = false;
    let welcomed = false;
    let sequence = -1;
    let heartbeat = 10000;
    let timer: ReturnType<typeof setTimeout>;
    let ackTimer: ReturnType<typeof setTimeout>;
    let processing = false;
    let bytes = 0;
    const queue: {
      message: Schema.Schema.Type<typeof envelope>;
      bytes: number;
      observedAt: number;
    }[] = [];
    const expected = new Set<string>();
    const active = new Set<string>();
    const key = (type: string, objectId: string) => `${type}:${objectId}`;
    const finish = (error?: Error) => {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      clearTimeout(ackTimer);
      signal.removeEventListener("abort", abort);
      queue.length = 0;
      bytes = 0;
      socket.terminate();
      if (error && !signal.aborted) reject(error);
      else resolve();
    };
    const current = () => {
      if (ended || signal.aborted) throw new Error("7TV observation ended");
    };
    const abort = () => finish();
    const watch = () => {
      clearTimeout(timer);
      timer = setTimeout(
        () => finish(new Error("7TV heartbeat or subscription timed out")),
        heartbeat * 2,
      );
    };
    const subscribe = (type: string, objectId: string) => {
      expected.add(key(type, objectId));
      socket.send(
        JSON.stringify({
          op: 35,
          d: { type, condition: { object_id: objectId } },
        }),
      );
    };
    const handle = async (
      message: Schema.Schema.Type<typeof envelope>,
      observedAt: number,
    ) => {
      current();
      if (message.op === 1) {
        if (welcomed) throw new Error("Duplicate 7TV welcome");
        const greeting = Schema.decodeUnknownSync(hello)(message.d);
        welcomed = true;
        heartbeat = greeting.heartbeat_interval;
        watch();
        subscribe("user.update", selected.user.id);
        if (setId !== null) {
          subscribe("emote_set.update", setId);
          subscribe("emote_set.delete", setId);
        }
        ackTimer = setTimeout(
          () => finish(new Error("7TV subscription acknowledgement timed out")),
          10000,
        );
        return;
      }
      if (!welcomed) throw new Error("7TV message before welcome");
      if (message.op === 5) {
        const ack = Schema.decodeUnknownSync(acknowledgement)(message.d);
        const binding = key(ack.data.type, ack.data.condition.object_id);
        if (!expected.has(binding) || active.has(binding))
          throw new Error("Unexpected 7TV subscription acknowledgement");
        active.add(binding);
        if (active.size === expected.size) {
          clearTimeout(ackTimer);
          hooks.snapshot?.(state);
          hooks.health(
            "observing",
            "Initial and reconnect intervals are not replayed",
          );
        }
        return;
      }
      if (message.op !== 0)
        throw new Error("7TV stream requested a new observation epoch");
      const event = Schema.decodeUnknownSync(dispatch)(message.d);
      if (!active.has(key(event.type, event.body.id)))
        throw new Error("7TV dispatch outside captured subscription");
      if (event.type === "emote_set.delete")
        throw new Error(
          "7TV selected set deleted; establishing a new baseline",
        );
      if (event.type === "user.update") {
        const entries = [
          ...(event.body.updated ?? []),
          ...(event.body.pushed ?? []),
          ...(event.body.pulled ?? []),
        ];
        if (entries.some((entry) => entry.key === "connections"))
          throw new Error(
            "7TV channel selection changed; establishing a new baseline",
          );
        return;
      }
      if (setId === null) throw new Error("7TV dispatch without selected set");
      const next = projectSevenTVEmoteChanges(message.d, setId, state);
      if (next.changes.length) {
        await hooks.accept(structuredClone(next.changes), {
          epoch,
          sequence: message.s,
          observedAt,
          isCurrent: () => !ended && !signal.aborted,
        });
        current();
      }
      state = next.next;
      hooks.snapshot?.(state);
    };
    const drain = async () => {
      if (processing) return;
      processing = true;
      try {
        while (!ended && queue.length) {
          const next = queue.shift()!;
          // Include the in-flight frame in the aggregate retained-byte bound.
          await handle(next.message, next.observedAt);
          bytes -= next.bytes;
        }
      } catch {
        finish(new Error("7TV selected observation could not be admitted"));
      } finally {
        processing = false;
      }
    };
    socket.on("message", (data) => {
      if (ended) return;
      try {
        const size =
          data instanceof ArrayBuffer
            ? data.byteLength
            : Array.isArray(data)
              ? data.reduce((n, x) => n + x.length, 0)
              : data.length;
        if (size > 1024 * 1024) throw new Error("7TV frame too large");
        const message = Schema.decodeUnknownSync(envelope)(
          JSON.parse(
            (Array.isArray(data)
              ? Buffer.concat(data)
              : Buffer.isBuffer(data)
                ? data
                : Buffer.from(data)
            ).toString("utf8"),
          ),
        );
        if (message.s !== sequence + 1)
          throw new Error("7TV sequence discontinuity");
        sequence = message.s;
        if (message.op === 2) {
          if (!welcomed) throw new Error("7TV heartbeat before welcome");
          Schema.decodeUnknownSync(
            Schema.Struct({
              count: Schema.Number.check(
                Schema.isInt(),
                Schema.isBetween({
                  minimum: 0,
                  maximum: Number.MAX_SAFE_INTEGER,
                }),
              ),
            }),
          )(message.d);
          watch();
          return;
        }
        if (
          queue.length + (processing ? 1 : 0) >= 256 ||
          bytes + size > 8 * 1024 * 1024
        )
          throw new Error("7TV queue capacity exceeded");
        bytes += size;
        queue.push({
          message,
          bytes: size,
          observedAt: (options.now ?? Date.now)(),
        });
        void drain();
      } catch {
        finish(new Error("7TV protocol or queue continuity lost"));
      }
    });
    socket.on("error", () => finish(new Error("7TV socket failed")));
    socket.on("close", () => finish(new Error("7TV socket closed")));
    signal.addEventListener("abort", abort, { once: true });
    watch();
    if (signal.aborted) abort();
  });
}

/** Public metadata only: never sends Twitch or 7TV credentials. */

export type SevenTVPlatform = "twitch" | "kick";
type Mapping = Schema.Schema.Type<typeof user>;
type Client = {
  platform: SevenTVPlatform;
  hooks: ChannelEmoteObserverHooks;
  controller: AbortController;
  signal: AbortSignal;
  failed: Promise<Error>;
  fail: (error: Error) => void;
};
type Resource = {
  members?: Membership;
  mapping: Mapping;
  clients: Set<Client>;
  controller: AbortController;
  task: Promise<void>;
  health: { status: "connecting" | "observing" | "gap"; reason?: string };
};
export const sevenTVBindingLimit = 2;
export const sevenTVRetainedAdmissionsPerPlatform = 2;

/** One host owns resolved user/set feeds. Native bindings always resolve their own
 * platform identity, including after a shared user changes one connection's set. */
export function makeSevenTVObservers(options: Options = {}) {
  const owner = new AbortController();
  const resources = new Map<string, Resource>();
  const bindings = new Map<
    SevenTVPlatform,
    { signal: AbortSignal; done: Promise<void> }
  >();
  const admissions = new Map<SevenTVPlatform, Set<Promise<void>>>([
    ["twitch", new Set()],
    ["kick", new Set()],
  ]);
  const read = (url: string, signal: AbortSignal) =>
    emoteAbortable(signal, () =>
      // A single retained HTTP owner bounds actual work even when fetch ignores
      // cancellation. A queued retired caller cannot dispatch after that lease.
      readPublicEmoteJson(url, owner.signal, (input, init) => {
        if (signal.aborted) return Promise.reject(signal.reason);
        return (options.fetcher ?? fetch)(input, init);
      }),
    );
  const detach = (resource: Resource, client: Client, error?: Error) => {
    resource.clients.delete(client);
    client.controller.abort();
    if (error) {
      client.hooks.health("gap", error.message);
      client.fail(error);
    }
    if (!resource.clients.size) resource.controller.abort();
  };
  const resourceFor = (mapping: Mapping): Resource => {
    const key = JSON.stringify([mapping.user.id, mapping.emote_set_id]);
    const found = resources.get(key);
    if (found && !found.controller.signal.aborted) return found;
    const resource: Resource = {
      mapping,
      clients: new Set(),
      controller: new AbortController(),
      task: Promise.resolve(),
      health: { status: "connecting" },
    };
    resources.set(key, resource);
    resource.task = Promise.resolve()
      .then(() =>
        observeResource(
          mapping,
          {
            accountId: mapping.id,
            snapshot(members) {
              resource.members = members;
              for (const client of resource.clients)
                if (!client.signal.aborted) client.hooks.snapshot?.(members);
            },
            health(status, reason) {
              resource.health = { status, ...(reason ? { reason } : {}) };
              for (const client of resource.clients)
                if (!client.signal.aborted) client.hooks.health(status, reason);
            },
            async accept(changes, observation) {
              const clients = [...resource.clients];
              await Promise.all(
                clients.map(async (client) => {
                  if (client.signal.aborted) return;
                  const pending = admissions.get(client.platform)!;
                  if (pending.size >= sevenTVRetainedAdmissionsPerPlatform) {
                    detach(
                      resource,
                      client,
                      new Error(
                        "7TV retained admission capacity reached; waiting for earlier work before rebaselining.",
                      ),
                    );
                    return;
                  }
                  const actual = Promise.resolve().then(() => {
                    if (
                      client.signal.aborted ||
                      resource.controller.signal.aborted
                    )
                      return;
                    return client.hooks.accept(structuredClone(changes), {
                      ...observation,
                      isCurrent: () =>
                        observation.isCurrent() &&
                        !client.signal.aborted &&
                        resource.clients.has(client),
                    });
                  });
                  pending.add(actual);
                  void actual
                    .finally(() => pending.delete(actual))
                    .catch(() => {});
                  try {
                    await emoteAbortable(
                      AbortSignal.any([
                        resource.controller.signal,
                        client.signal,
                      ]),
                      () => actual,
                    );
                  } catch (error) {
                    if (
                      !client.signal.aborted &&
                      !resource.controller.signal.aborted
                    )
                      detach(
                        resource,
                        client,
                        error instanceof Error
                          ? error
                          : new Error("7TV consumer admission failed."),
                      );
                  }
                }),
              );
            },
          },
          resource.controller.signal,
          options,
          read,
        ),
      )
      .finally(() => {
        resource.controller.abort();
        if (resources.get(key) === resource) resources.delete(key);
      });
    void resource.task.catch(() => {});
    return resource;
  };
  return {
    async observe(
      platform: SevenTVPlatform,
      hooks: ChannelEmoteObserverHooks,
      signal: AbortSignal,
    ) {
      const combined = AbortSignal.any([signal, owner.signal]);
      if (combined.aborted) return;
      const previous = bindings.get(platform);
      if (previous) {
        if (!previous.signal.aborted)
          throw new Error("7TV already observes this native platform binding.");
        await emoteAbortable(combined, () => previous.done);
      }
      if (bindings.size >= sevenTVBindingLimit)
        throw new Error("7TV native binding capacity reached.");
      let finish!: () => void;
      const binding = {
        signal: combined,
        done: new Promise<void>((resolve) => {
          finish = resolve;
        }),
      };
      bindings.set(platform, binding);
      hooks.health("connecting");
      try {
        while (!combined.aborted) {
          let resource: Resource | undefined, client: Client | undefined;
          try {
            const pending = admissions.get(platform)!;
            while (
              pending.size >= sevenTVRetainedAdmissionsPerPlatform &&
              !combined.aborted
            ) {
              hooks.health(
                "gap",
                "Waiting for retained 7TV admission work before rebaselining.",
              );
              await emoteAbortable(combined, () =>
                Promise.race([...pending].map((work) => work.catch(() => {}))),
              );
            }
            if (combined.aborted) break;
            const mapping = await read(
              `https://7tv.io/v3/users/${platform}/${encodeURIComponent(hooks.accountId)}`,
              combined,
            );
            if (mapping.status === 404) {
              hooks.health(
                "gap",
                `7TV has no public mapping for this ${platform === "twitch" ? "Twitch" : "Kick"} channel. Check its linked accounts on 7TV.`,
              );
              await delay(options.retryMs ?? 5000, combined);
              continue;
            }
            const selected = Schema.decodeUnknownSync(user)(mapping.body);
            if (
              selected.id !== hooks.accountId ||
              selected.platform !== (platform === "twitch" ? "TWITCH" : "KICK")
            )
              throw new Error("7TV channel mapping identity mismatch.");
            resource = resourceFor(selected);
            const controller = new AbortController();
            let fail!: (error: Error) => void;
            client = {
              platform,
              hooks,
              controller,
              signal: AbortSignal.any([combined, controller.signal]),
              failed: new Promise<Error>((resolve) => {
                fail = resolve;
              }),
              fail: (error) => fail(error),
            };
            resource.clients.add(client);
            if (resource.members) hooks.snapshot?.(resource.members);
            hooks.health(resource.health.status, resource.health.reason);
            await emoteAbortable(combined, () =>
              Promise.race([
                resource!.task,
                client!.failed.then((error) => {
                  throw error;
                }),
              ]),
            );
          } catch {
            if (!combined.aborted)
              hooks.health(
                "gap",
                "7TV continuity unavailable; retrying with a fresh native account mapping and baseline.",
              );
          } finally {
            if (resource && client) detach(resource, client);
          }
          if (!combined.aborted) await delay(options.retryMs ?? 5000, combined);
        }
      } finally {
        if (bindings.get(platform) === binding) bindings.delete(platform);
        finish();
      }
    },
    async close() {
      owner.abort();
      for (const resource of resources.values()) resource.controller.abort();
      await Promise.allSettled(
        [...resources.values()].map((resource) => resource.task),
      );
      await Promise.allSettled(
        [...bindings.values()].map((binding) => binding.done),
      );
      await Promise.allSettled(
        [...admissions.values()].flatMap((pending) => [...pending]),
      );
      await drainPublicEmoteReads(owner.signal);
    },
  };
}
