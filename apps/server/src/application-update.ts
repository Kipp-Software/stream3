import { setTimeout as delay } from "node:timers/promises";
import { LiveNotIdleError } from "./live-maintenance.ts";

/** One activation boundary for downloaded updates and externally replaced apps.
 * Live arbitrates idle retirement against start commands; Studio stays usable
 * while it refuses. Cancellation never turns an uncertain response into a stop. */
export async function retireApplicationWhenIdle(
  owner: {
    retireLive: (signal: AbortSignal) => Promise<void>;
    stopStudio: () => Promise<void>;
    waiting?: (reason: string) => void;
    wait?: (signal: AbortSignal) => Promise<void>;
  },
  signal: AbortSignal,
) {
  while (true) {
    signal.throwIfAborted();
    try {
      await owner.retireLive(
        AbortSignal.any([signal, AbortSignal.timeout(30000)]),
      );
      break;
    } catch (error) {
      if (!(error instanceof LiveNotIdleError)) throw error;
      owner.waiting?.(error.message);
      await (owner.wait?.(signal) ?? delay(2000, undefined, { signal }));
    }
  }
  // Retirement has committed. Finish stopping Studio even if cancellation races
  // its acknowledgement; a caller may subsequently restart the same release.
  await owner.stopStudio();
}
