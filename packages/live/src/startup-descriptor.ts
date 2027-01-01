import { watch } from "node:fs/promises";
import { basename, dirname } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

/** A change only advances the next poll. Always read and authenticate the
 * descriptor, including when watching failed or the file already existed. */
export function startupDescriptor(path: string) {
  const file = basename(path);
  const lifetime = new AbortController();
  let notification = new AbortController();
  const close = () => lifetime.abort();
  async function observe() {
    try {
      for await (const { filename } of watch(dirname(path), {
        persistent: false,
        signal: lifetime.signal,
      })) {
        if (filename === file) notification.abort();
      }
    } catch {
      // Disposal, unsupported filesystems and exhausted watch limits all
      // leave the independently bounded readiness poll in control.
    }
  }
  void observe();
  // Atomic renames need one wake. Broadcast can write a second time to
  // publish its port. Coalesce duplicates and bound extra reads either way.
  let remaining = 2;
  return {
    async wait(ms: number, signal?: AbortSignal) {
      const event = notification.signal;
      try {
        await delay(ms, undefined, {
          signal: signal ? AbortSignal.any([signal, event]) : event,
        });
        return false;
      } catch (error) {
        if (!event.aborted || signal?.aborted) throw error;
        if (--remaining === 0) close();
        notification = new AbortController();
        return true;
      }
    },
    [Symbol.dispose]: close,
  };
}
