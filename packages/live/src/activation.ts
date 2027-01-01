import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import { superviseConsumer, type ConsumerFailure } from "@stream3/workflows";

// Standalone domain runtimes are active at construction. The process installs
// one closed gate before building any services. Closing a failed boot's scope
// interrupts all waiters without opening the gate.
const Activation = Context.Reference<Effect.Effect<void>>(
  "stream3/Activation",
  {
    defaultValue: () => Effect.void,
  },
);
export const awaitActivation = Effect.flatten(Activation);

export const makeActivation = () => {
  const ready = Deferred.makeUnsafe<void>();
  return {
    layer: Layer.succeed(Activation, Deferred.await(ready)),
    activate: Deferred.succeed(ready, undefined).pipe(Effect.asVoid),
  };
};

/** Report one-shot startup failures without replaying any work already dispatched. */
export const forkLiveStartup =
  (name: string) =>
  <A, E, R>(start: Effect.Effect<A, E, R>) =>
    awaitActivation.pipe(
      Effect.andThen(start),
      Effect.tapCause((cause) =>
        Cause.hasInterruptsOnly(cause)
          ? Effect.void
          : Effect.logError(name + " failed", cause),
      ),
      Effect.forkScoped,
    );

/** Only replay-safe consumers belong here. Activation and scope close are
 * outside the retry loop. One-shot startup and command dispatch stay separate. */
export const forkLiveConsumer =
  (
    name: string,
    report?: ConsumerFailure,
    shutdown?: {
      fence: () => void;
      timeoutMs: number;
    },
  ) =>
  <A, E, R>(worker: Effect.Effect<A, E, R>) => {
    const run = Effect.andThen(
      awaitActivation,
      worker.pipe(superviseConsumer(name, report)),
    );
    if (!shutdown) return Effect.forkScoped(run);
    // A bounded close requires its owner to fence admission and settle all
    // receipts before interruption. Observe even a commit that outlives close.
    return Effect.acquireRelease(
      Effect.forkDetach(
        run.pipe(
          Effect.onExit((exit) =>
            Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)
              ? Effect.logError(name + " stopped", exit.cause)
              : Effect.void,
          ),
        ),
      ),
      (fiber) =>
        Effect.sync(shutdown.fence).pipe(
          Effect.ensuring(
            Fiber.interrupt(fiber).pipe(
              Effect.timeoutOrElse({
                duration: shutdown.timeoutMs,
                orElse: () =>
                  Effect.logWarning(name + " is still stopping after close"),
              }),
            ),
          ),
        ),
    );
  };

// The durable queue owns progress. Scan on activation and after every restart,
// so a consumed or coalesced wake can never strand committed work.
export const forkDurableConsumer = <E, R>(
  name: string,
  wake: Queue.Queue<void>,
  poll: Effect.Effect<boolean, E, R>,
  report: ConsumerFailure,
) =>
  Effect.forever(
    Effect.flatMap(poll, (more) => (more ? Effect.yieldNow : Queue.take(wake))),
  ).pipe(forkLiveConsumer(name, report));
