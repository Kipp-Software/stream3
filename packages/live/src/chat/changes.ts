import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";

/** A single reader per projection. Coalesce signals until the next flush
 * without delaying it indefinitely under continuous chat. The reader always
 * rereads the current ordered window, including any intervening moderation. */
export const chatChanges = Effect.fn(function* (
  sources: readonly { subscribe(listener: () => void): () => void }[],
  active: () => boolean,
  batchMs: number,
) {
  const wake = yield* Queue.dropping<void>(1);
  const signal = () => {
    if (active()) Queue.offerUnsafe(wake, undefined);
  };
  for (const source of sources) {
    yield* Effect.acquireRelease(
      Effect.sync(() => source.subscribe(signal)),
      (unsubscribe) => Effect.sync(unsubscribe),
    );
  }
  return Stream.fromQueue(wake).pipe(
    Stream.mapEffect(() => Effect.delay(Queue.clear(wake), batchMs)),
    Stream.as(undefined),
  );
});
