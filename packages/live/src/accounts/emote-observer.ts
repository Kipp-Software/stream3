import { providerFetch as fetch } from "@stream3/providers/testing-transport";
export type ChannelEmoteChange = {
  action: "added" | "removed";
  id: string;
  name: string;
  imageUrl: string;
};
export type ChannelEmoteObservation = {
  epoch: string;
  sequence: number;
  observedAt: number;
  isCurrent: () => boolean;
};
export type ChannelCatalog = ReadonlyMap<
  string,
  Omit<ChannelEmoteChange, "action">
>;
export type ChannelEmoteObserverHooks = {
  /** Only committed membership. Maps are replaced after admission, never mutated. */
  snapshot?: (members: ChannelCatalog) => void;
  accountId: string;
  accept: (
    changes: readonly ChannelEmoteChange[],
    observation: ChannelEmoteObservation,
  ) => Promise<void>;
  health: (status: "connecting" | "observing" | "gap", reason?: string) => void;
};
export type ChannelEmoteStream = (
  hooks: ChannelEmoteObserverHooks,
  signal: AbortSignal,
) => Promise<void>;
export function emoteAbortable<A>(
  signal: AbortSignal,
  work: () => Promise<A>,
): Promise<A> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    work()
      .then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", abort));
  });
}
const pendingReads = new WeakMap<AbortSignal, Promise<unknown>>();
/** Complete public metadata only; this reader never receives platform credentials. */
export async function readPublicEmoteJson(
  url: string,
  signal: AbortSignal,
  fetcher: typeof fetch = fetch,
): Promise<{ status: 200 | 404; body: unknown }> {
  // Recheck after every wait: multiple observers may have waited for the same
  // actual read, and only the first resumed caller may acquire the next lease.
  let previous: Promise<unknown> | undefined;
  while ((previous = pendingReads.get(signal)))
    await emoteAbortable(signal, () =>
      previous!.then(
        () => undefined,
        () => undefined,
      ),
    );
  if (signal.aborted) throw signal.reason;
  const bounded = AbortSignal.any([signal, AbortSignal.timeout(8000)]);
  const work = (async () => {
    const response = await fetcher(url, { redirect: "error", signal: bounded });
    if (response.status === 404) {
      await response.body?.cancel();
      return { status: 404 as const, body: null };
    }
    if (response.status !== 200 || !response.body) {
      await response.body?.cancel();
      throw Error("Emote catalog unavailable.");
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    try {
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        bytes += part.value.byteLength;
        if (bytes > 8 * 1024 * 1024)
          throw Error("Emote catalog exceeds the 8 MiB limit.");
        chunks.push(part.value);
      }
      if (bounded.aborted) throw bounded.reason;
      return {
        status: 200 as const,
        body: JSON.parse(Buffer.concat(chunks).toString("utf8")),
      };
    } finally {
      await reader.cancel().catch(() => {});
    }
  })();
  pendingReads.set(signal, work);
  void work
    .finally(() => {
      if (pendingReads.get(signal) === work) pendingReads.delete(signal);
    })
    .catch(() => {});
  return emoteAbortable(bounded, () => work);
}
/** Logical cancellation does not release a fetch/body lease that ignored it. */
export async function drainPublicEmoteReads(
  signal: AbortSignal,
): Promise<void> {
  let pending: Promise<unknown> | undefined;
  while ((pending = pendingReads.get(signal))) await pending.catch(() => {});
}
