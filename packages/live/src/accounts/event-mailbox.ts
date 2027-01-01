import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import { forkLiveConsumer } from "../activation.ts";

/** Callback transports cannot suspend an offer. Keep display traffic sliding and
 * signal overload explicitly for messages whose effects must never be discarded. */
export function eventMailbox<A>(options: {
  capacity: number;
  process: (value: A) => Effect.Effect<void, unknown>;
  failed: (error: unknown) => void;
  pressure?: (paused: boolean) => void;
}) {
  return Effect.gen(function* () {
    type Entry = { order: number; value: A };
    const control = yield* Queue.dropping<Entry>(options.capacity);
    const display = yield* Queue.sliding<Entry>(options.capacity);
    let order = 0;
    const wake = yield* Queue.sliding<void>(1);
    let closed = false;
    yield* Effect.forever(
      Effect.gen(function* () {
        yield* Queue.take(wake);
        while (Queue.sizeUnsafe(control) || Queue.sizeUnsafe(display)) {
          // Retained events preserve arrival order: a deletion must follow the chat it removes.
          const controlOrder = Queue.sizeUnsafe(control)
            ? (yield* Queue.peek(control)).order
            : Infinity;
          const displayOrder = Queue.sizeUnsafe(display)
            ? (yield* Queue.peek(display)).order
            : Infinity;
          const { value } = yield* Queue.take(
            controlOrder < displayOrder ? control : display,
          );
          // The handler owns its commit boundary. Closing the mailbox
          // interrupts waits for work already retained by another owner.
          yield* Effect.suspend(() => options.process(value)).pipe(
            Effect.catchCause((cause) =>
              Cause.hasInterrupts(cause)
                ? Effect.failCause(cause)
                : Effect.sync(() => options.failed(Cause.squash(cause))),
            ),
          );
          options.pressure?.(Queue.sizeUnsafe(control) >= options.capacity / 2);
          yield* Effect.yieldNow;
        }
      }),
    ).pipe(
      forkLiveConsumer("Provider event mailbox", () =>
        Queue.offerUnsafe(wake, undefined),
      ),
    );
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        closed = true;
      }),
    );
    return {
      offer(value: A, kind: "display" | "control") {
        if (closed) return false;
        const accepted = Queue.offerUnsafe(
          kind === "display" ? display : control,
          {
            order: order++,
            value,
          },
        );
        if (kind === "control")
          options.pressure?.(Queue.sizeUnsafe(control) >= options.capacity / 2);
        Queue.offerUnsafe(wake, undefined);
        return accepted;
      },
      get pending() {
        return Queue.sizeUnsafe(control) + Queue.sizeUnsafe(display);
      },
    };
  });
}
