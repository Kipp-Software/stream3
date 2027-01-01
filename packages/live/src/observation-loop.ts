import * as Effect from "effect/Effect";
import * as Latch from "effect/Latch";

/** Suspend observers when they have no polling or retry work. The owner
 * publishes each change synchronously and retains work while asleep. Always
 * recheck after a wake, including one that raced entry into the wait. */
export function observationLoop(active: () => boolean) {
  const configured = Latch.makeUnsafe(false);
  return {
    wakeObservers: () => configured.openUnsafe(),
    runObservers: <E, R>(tick: Effect.Effect<void, E, R>) =>
      Effect.forever(
        Effect.suspend(() => {
          if (active()) return tick;
          configured.closeUnsafe();
          return configured.await;
        }),
      ),
  };
}
