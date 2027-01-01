/** Retain only the newest visual update until the next paint. Gesture completion
 * flushes it before recording history; disposal cancels work for an old view. */
export function createFrameUpdate(
  request: (callback: FrameRequestCallback) => number = (callback) =>
    requestAnimationFrame(callback),
  cancel: (id: number) => void = (id) => cancelAnimationFrame(id),
) {
  let frame: number | undefined;
  let pending: (() => void) | undefined;
  const clear = () => {
    if (frame !== undefined) cancel(frame);
    frame = undefined;
  };
  const flush = () => {
    clear();
    const update = pending;
    pending = undefined;
    update?.();
  };
  return {
    schedule(update: () => void) {
      pending = update;
      frame ??= request(flush);
    },
    flush,
    cancel() {
      clear();
      pending = undefined;
    },
  };
}
