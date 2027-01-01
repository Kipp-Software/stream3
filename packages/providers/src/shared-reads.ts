import { setMaxListeners } from "node:events";
import { createHash } from "node:crypto";
import { providerJson, ProviderError } from "./accounts.ts";

export type ReadFreshness =
  | { type: "in-flight" }
  | { type: "after"; time: number };
export type ProviderRead = {
  url: string;
  headers: HeadersInit;
  freshness?: ReadFreshness;
  signal?: AbortSignal;
};
type Response = { body: unknown; status: number };
type Pending = {
  origin: string;
  started: number;
  controller: AbortController;
  consumers: number;
  promise: Promise<Response>;
};
export const providerDataOrigins = {
  twitch: "https://api.twitch.tv",
  kick: "https://api.kick.com",
  youtube: "https://www.googleapis.com",
} as const;
const origins = new Set<string>(Object.values(providerDataOrigins));
/** Only authenticated provider data reads qualify. OAuth and arbitrary user URLs do not. */
export function shareableProviderRead(url: string, init: RequestInit = {}) {
  const parsed = new URL(url);
  return (
    origins.has(parsed.origin) &&
    (init.method ?? "GET").toUpperCase() === "GET" &&
    !init.body &&
    /^(\/helix\/|\/public\/v1\/|\/youtube\/v3\/)/.test(parsed.pathname)
  );
}
function readKey(input: ProviderRead) {
  const url = new URL(input.url);
  // A query for exactly one user returns at most one stream, regardless of page size.
  if (
    url.origin === "https://api.twitch.tv" &&
    url.pathname === "/helix/streams" &&
    url.searchParams.getAll("user_id").length === 1 &&
    !url.searchParams.has("user_login") &&
    !url.searchParams.has("first")
  )
    url.searchParams.set("first", "1");
  url.searchParams.sort();
  return createHash("sha256")
    .update(
      JSON.stringify([
        url.href,
        [...new Headers(input.headers).entries()].sort(([a], [b]) =>
          a.localeCompare(b),
        ),
      ]),
    )
    .digest("hex");
}
/** Host-owned, bounded single-flight reads. No completed responses are retained.
 * Each waiter owns cancellation; the last waiter aborts the transport. Writes
 * invalidate joining without cancelling reads which already have consumers. */
export function providerReads(
  options: {
    limit?: number;
    request?: typeof providerJson;
    now?: () => number;
  } = {},
) {
  const pending = new Map<string, Pending>();
  const active = new Set<Pending>();
  const now = options.now ?? Date.now;
  let closed = false;
  let consumers = 0;
  return {
    invalidate(origin?: string) {
      for (const [key, entry] of pending)
        if (!origin || entry.origin === origin) pending.delete(key);
    },
    close() {
      closed = true;
      pending.clear();
      for (const entry of active) entry.controller.abort();
    },
    async read(input: ProviderRead): Promise<Response> {
      input = { ...input, headers: new Headers(input.headers) };
      if (closed) throw new ProviderError(503, "closed");
      input.signal?.throwIfAborted();
      if (!shareableProviderRead(input.url))
        throw new ProviderError(400, "unsupported-read");
      if (consumers >= 1024)
        throw new ProviderError(503, "read-consumer-capacity");
      const key = readKey(input);
      let entry = pending.get(key);
      const freshness = input.freshness ?? { type: "in-flight" };
      const earliest = freshness.type === "after" ? freshness.time : -Infinity;
      if (
        !entry ||
        entry.started < earliest ||
        entry.controller.signal.aborted
      ) {
        if (active.size >= (options.limit ?? 128))
          throw new ProviderError(503, "read-capacity");
        const controller = new AbortController();
        setMaxListeners(0, controller.signal); // Waiters are explicitly bounded below.
        let status = 200;
        const selected: Pending = {
          origin: new URL(input.url).origin,
          started: now(),
          controller,
          consumers: 0,
          promise: Promise.resolve()
            .then(async () => {
              controller.signal.throwIfAborted();
              return {
                body: await (options.request ?? providerJson)(
                  input.url,
                  { headers: input.headers },
                  controller.signal,
                  (value) => {
                    status = value;
                  },
                ),
                status,
              };
            })
            .finally(() => {
              active.delete(selected);
              if (pending.get(key) === selected) pending.delete(key);
            }),
        };
        active.add(selected);
        pending.set(key, selected);
        entry = selected;
      }
      const selected = entry;
      selected.consumers++;
      consumers++;
      return new Promise<Response>((resolve, reject) => {
        let settled = false;
        const finish = (
          result:
            | { type: "success"; value: Response }
            | { type: "failure"; error: unknown },
        ) => {
          if (settled) return;
          settled = true;
          consumers--;
          input.signal?.removeEventListener("abort", abort);
          selected.controller.signal.removeEventListener("abort", shutdown);
          if (--selected.consumers === 0) {
            selected.controller.abort();
            if (pending.get(key) === selected) pending.delete(key);
          }
          if (result.type === "success") resolve(result.value);
          else reject(result.error);
        };
        const abort = () =>
          finish({ type: "failure", error: input.signal?.reason });
        const shutdown = () =>
          finish({ type: "failure", error: selected.controller.signal.reason });
        selected.controller.signal.addEventListener("abort", shutdown, {
          once: true,
        });
        input.signal?.addEventListener("abort", abort, { once: true });
        if (input.signal?.aborted) abort();
        selected.promise.then(
          (value) => finish({ type: "success", value }),
          (error) => finish({ type: "failure", error }),
        );
      });
    },
  };
}
export type ProviderReads = ReturnType<typeof providerReads>;
