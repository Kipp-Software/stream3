import {
  browserTestDurationMs,
  rendererHealthLimits,
  type BroadcastPacket,
} from "@stream3/contracts";
import type { RendererHealth } from "@stream3/live/renderer-health";
import { RequestError } from "@stream3/workflows/errors";
import * as Effect from "effect/Effect";
import { randomUUID } from "node:crypto";

/** Browser checks never enter the activity journal or the alert queue. A
 * shared projection wakes the readers, then each socket checks its audience. */
export function browserTests(
  health: RendererHealth,
  invalidate: (id: string) => void,
) {
  const active = new Map<
    string,
    {
      signal: { id: string; startedAt: number };
      audience: WeakSet<object>;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  const clear = (id: string) => {
    clearTimeout(active.get(id)?.timer);
    active.delete(id);
  };
  return {
    [Symbol.dispose]() {
      for (const id of active.keys()) clear(id);
    },
    clear,
    snapshot: (id: string) => active.get(id)?.signal ?? null,
    start: Effect.fn(function* (id: string, generation: number) {
      const readers = health.browserReaders(id, generation);
      if (!readers.length)
        return yield* Effect.fail(
          new RequestError(
            "Connect a browser to the current overlay URL before sending a test.",
            409,
          ),
        );
      if (active.has(id))
        return yield* Effect.fail(
          new RequestError(
            "A test is already showing. Wait for it to finish before trying again.",
            409,
          ),
        );
      if (active.size >= rendererHealthLimits.observers)
        return yield* Effect.fail(
          new RequestError("Too many browser tests. Try again shortly.", 429),
        );
      const signal = { id: randomUUID(), startedAt: Date.now() };
      const timer = setTimeout(() => {
        active.delete(id);
        invalidate(id);
      }, browserTestDurationMs);
      timer.unref();
      active.set(id, { signal, audience: new WeakSet(readers), timer });
      invalidate(id);
      return { ok: true as const };
    }),
    deliver(
      owner: object,
      id: string,
      generation: number,
      packet: BroadcastPacket,
    ) {
      const reader = health.browserSync(owner, id, generation);
      const signal = packet.patch.browserTest;
      if (!signal) return packet;
      const test = active.get(id);
      if (test?.signal.id === signal.id && test.audience.has(reader))
        return packet;
      // Never replay an old test through a reset, a cached cursor or a new
      // connection sharing the same URL. The pooled packet is immutable.
      return { ...packet, patch: { ...packet.patch, browserTest: null } };
    },
  };
}
