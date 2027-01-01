import type { SyncCursor } from "@stream3/contracts";
import { createSubscription } from "./subscriptions.ts";
import { RequestError } from "@stream3/workflows/errors";

/** One bounded journal owner per credential scope. Active polls cannot be evicted. */
export function subscriptionPool<S extends object>(
  options: { immutable?: boolean } = {},
) {
  const subscriptions = new Map<
    string,
    ReturnType<typeof createSubscription<S>>
  >();
  let closed = false;
  return {
    poll(
      key: string,
      read: (signal: AbortSignal) => Promise<S>,
      cursor?: SyncCursor,
      waitMs?: number,
      signal?: AbortSignal,
      onSubscribe?: (invalidate: () => void) => () => void,
    ) {
      if (closed)
        return Promise.reject(new RequestError("Subscriptions closed", 503));
      let subscription = subscriptions.get(key);
      if (!subscription) {
        if (subscriptions.size >= 128) {
          const idle = [...subscriptions].find(([, value]) => value.idle);
          if (!idle)
            return Promise.reject(
              new RequestError("Too many active subscriptions", 429),
            );
          idle[1].close();
          subscriptions.delete(idle[0]);
        }
        subscription = createSubscription(read, options, onSubscribe);
        subscriptions.set(key, subscription);
      }
      return subscription.poll(cursor, waitMs, signal);
    },
    invalidate: () => {
      for (const subscription of subscriptions.values())
        subscription.invalidate();
    },
    close() {
      closed = true;
      for (const subscription of subscriptions.values()) subscription.close();
      subscriptions.clear();
    },
  };
}
