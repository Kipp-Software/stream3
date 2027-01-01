import type { Stream3Client } from "@stream3/client";
import type { ApiInput } from "@stream3/contracts";
import timers from "node:timers/promises";

/** Retry only the idempotent receipt, after the renderer has been released. */
export async function acknowledgeAudio(
  client: Pick<Stream3Client, "request">,
  completion: ApiInput<"/api/audio/complete">,
  signal: AbortSignal,
) {
  const delays = [250, 750, 1500];
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    try {
      await client.request("/api/audio/complete", completion, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
      });
      return;
    } catch (error) {
      signal.throwIfAborted();
      const delay = delays[attempt];
      if (delay === undefined) throw error;
      await timers.setTimeout(delay, undefined, { signal });
    }
  }
}
