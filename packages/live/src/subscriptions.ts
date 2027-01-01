import { randomUUID } from "node:crypto";
import type { SyncCursor } from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";

export type StatePacket<S> = SyncCursor & { reset: boolean; patch: Partial<S> };

/** One ordered publisher per authorization scope. Slow clients receive a fresh
 * snapshot; reconnects replay only committed patches within the bounded journal. */
export function createSubscription<S extends object>(
  read: (signal: AbortSignal) => Promise<S>,
  options: { immutable?: boolean } = {},
  onSubscribe?: (invalidate: () => void) => () => void,
) {
  const epoch = randomUUID();
  let sequence = 0;
  let state: S | undefined;
  let inputs: Record<string, unknown> = {};
  let serialized: Record<string, string | undefined> = {};
  const journal: { packet: StatePacket<S>; bytes: number }[] = [];
  let journalBytes = 0;
  const publish = (next: S) => {
    const nextSerialized = Object.fromEntries(
      Object.entries(next).map(([key, value]) => [
        key,
        options.immutable && Object.is(inputs[key], value)
          ? serialized[key]
          : JSON.stringify(value),
      ]),
    );
    const patch = Object.fromEntries(
      Object.entries(next).filter(
        ([key]) => serialized[key] !== nextSerialized[key],
      ),
    ) as Partial<S>;
    if (state && !Object.keys(patch).length) {
      inputs = Object.fromEntries(Object.entries(next));
      return;
    }
    const copied = structuredClone(patch);
    const packet = {
      epoch,
      sequence: sequence + 1,
      reset: false,
      patch: copied,
    };
    const bytes = Buffer.byteLength(JSON.stringify(packet));
    sequence++;
    inputs = Object.fromEntries(Object.entries(next));
    state = { ...state, ...copied } as S;
    serialized = nextSerialized;
    journal.push({ packet, bytes });
    journalBytes += bytes;
    while (journal.length > 32 || journalBytes > 1024 * 1024)
      journalBytes -= journal.shift()!.bytes;
  };
  const packet = (cursor?: SyncCursor): StatePacket<S> => {
    if (
      !cursor ||
      cursor.epoch !== epoch ||
      cursor.sequence > sequence ||
      cursor.sequence < (journal[0]?.packet.sequence ?? sequence + 1) - 1
    )
      return { epoch, sequence, reset: true, patch: state! };
    return {
      epoch,
      sequence,
      reset: false,
      patch: Object.assign(
        {},
        ...journal
          .filter((entry) => entry.packet.sequence > cursor.sequence)
          .map((entry) => entry.packet.patch),
      ),
    };
  };

  // Each transport owns its deadline and cancellation. Only the final departure
  // aborts the shared read. Retired reads cannot advance a new cursor.
  const waiters = new Set<(failure?: { error: unknown }) => void>();
  let reading: AbortController | undefined;
  let invalidated = true;
  let readAt = 0;
  let closed = false;
  let scheduled: ReturnType<typeof setTimeout> | undefined;
  const schedule = () => {
    if (invalidated && waiters.size && !reading && !scheduled)
      scheduled = setTimeout(() => {
        scheduled = undefined;
        void refresh();
      }, 16);
  };
  const refresh = async () => {
    if (reading || closed || !waiters.size) return;
    const controller = new AbortController();
    reading = controller;
    try {
      invalidated = false;
      let next = await read(controller.signal);
      if (controller.signal.aborted) return;
      // Include a change that raced acquisition before acknowledging the cursor.
      // Subsequent changes belong to the next generation, even under continuous input.
      if (invalidated) {
        invalidated = false;
        next = await read(controller.signal);
        if (controller.signal.aborted) return;
      }
      publish(next);
      readAt = Date.now();
      reading = undefined;
      for (const notify of waiters) notify();
      schedule();
    } catch (error) {
      if (controller.signal.aborted) return;
      reading = undefined;
      invalidated = true;
      for (const notify of waiters) notify({ error });
    }
  };
  const invalidate = () => {
    invalidated = true;
    schedule();
  };
  const release = onSubscribe?.(invalidate);
  return {
    get idle() {
      return waiters.size === 0;
    },
    poll(cursor?: SyncCursor, waitMs = 10000, signal?: AbortSignal) {
      return new Promise<StatePacket<S>>((resolve, reject) => {
        if (closed) return reject(new Error("Subscription closed"));
        if (signal?.aborted) return reject(signal.reason);
        const current = () =>
          !!state && cursor?.epoch === epoch && cursor.sequence === sequence;
        const finish = (failure?: { error: unknown }) => {
          if (!waiters.delete(notify)) return;
          clearTimeout(timer);
          signal?.removeEventListener("abort", cancel);
          if (!waiters.size) {
            clearTimeout(scheduled);
            scheduled = undefined;
            if (reading) {
              const previous = reading;
              reading = undefined;
              invalidated = true;
              previous.abort();
            }
          }
          if (failure) reject(failure.error);
          else resolve(packet(cursor));
        };
        const cancel = () => finish({ error: signal?.reason });
        const notify = (failure?: { error: unknown }) => {
          if (failure || !current() || waitMs <= 0) finish(failure);
        };
        // Only idle subscriptions can confirm freshness with an empty patch.
        // A stalled read must fail its caller without cancelling other readers.
        const heartbeat = current() && waitMs > 0;
        const timer = setTimeout(
          () =>
            heartbeat && !reading && !invalidated
              ? finish()
              : finish({
                  error: new RequestError("Subscription read timed out", 503),
                }),
          heartbeat ? Math.min(10000, waitMs) : 10000,
        );
        waiters.add(notify);
        signal?.addEventListener("abort", cancel, { once: true });
        if (reading) return;
        if (!invalidated && state && Date.now() - readAt < 1000) notify();
        else {
          clearTimeout(scheduled);
          scheduled = undefined;
          void refresh();
        }
      });
    },
    invalidate,
    close() {
      if (closed) return;
      closed = true;
      release?.();
      for (const notify of waiters)
        notify({ error: new Error("Subscription closed") });
    },
  };
}
