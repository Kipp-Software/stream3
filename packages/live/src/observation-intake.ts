import { randomUUID } from "node:crypto";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Latch from "effect/Latch";
import * as Queue from "effect/Queue";
import {
  observationQueueLimit,
  type ObsAutomationGap,
  type TwitchOperationalGap,
} from "@stream3/contracts";
import {
  projectionWriter,
  workflow,
  type DatabaseConnection,
  type Workflow,
} from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import { AutomationInputAdmissionError } from "./activity-journal.ts";
import { forkLiveConsumer } from "./activation.ts";
import type { ObservationMarkers } from "./observation-markers.ts";

type Gap = ObsAutomationGap | TwitchOperationalGap;
type Reason<G extends Gap> = Omit<G, "id" | "since">;

/** One ordered worker and durable gap per feed. Adapters own the immutable
 * observation, how much capacity it occupies and its delivery acknowledgement. */
export const makeObservationIntake = Effect.fn(function* <
  G extends Gap,
  A extends object,
>(options: {
  name: string;
  orm: DatabaseConnection["Service"];
  markers: ObservationMarkers<G>;
  countPending: boolean;
  weight: (item: A) => number;
  /** Journal admission must deduplicate retries by immutable input identity. */
  admit: (item: A) => Workflow<unknown>;
  settle?: (item: A, error?: Error) => void;
  loss: (
    item: A,
    reason: "overload" | AutomationInputAdmissionError["reason"],
  ) => Reason<G> | undefined;
}) {
  const { orm, markers, name, weight, settle } = options;
  const newGap = (cause: Reason<G> | { reason: "restart" }) =>
    markers.decode({ ...cause, id: randomUUID(), since: Date.now() });
  const saved = yield* markers.read(orm);
  let gap = saved?.gap
    ? markers.decode(saved.gap)
    : saved?.active
      ? newGap({ reason: "restart" })
      : null;
  const wake = yield* Queue.sliding<void>(1);
  const drained = yield* Latch.make(true);
  const queue: A[] = [];
  let queued = 0;
  let pending: A | undefined;
  let open = true;
  let dirty = false;
  let reservation: G | undefined;
  let retryAt: number | undefined;

  const signal = () => {
    drained.closeUnsafe();
    Queue.offerUnsafe(wake, undefined);
  };
  const latch = (cause: Reason<G>) => {
    // A loss during acknowledgement belongs to a new gap. The outstanding
    // save can only clear the exact gap the user reviewed.
    if (!open || (gap && gap !== reservation)) return;
    gap = newGap(cause);
    dirty = true;
    signal();
  };
  const offer = (item: A) => {
    if (!open) return false;
    const size = weight(item);
    const inFlight = options.countPending && pending ? weight(pending) : 0;
    if (queued + inFlight + size > observationQueueLimit) {
      const cause = options.loss(item, "overload");
      if (cause) latch(cause);
      return false;
    }
    queue.push(item);
    queued += size;
    signal();
    return true;
  };
  const busy = () => !!(pending || queue.length || dirty || reservation);
  const snapshot = () => {
    const common = { queued, pending: !!pending };
    const retry =
      retryAt === undefined
        ? undefined
        : { status: "retrying" as const, nextRetryAt: retryAt };
    if (gap)
      return {
        status: "paused" as const,
        ...common,
        gap: { ...gap },
        drain: retry ?? {
          status: busy() ? ("working" as const) : ("idle" as const),
        },
      };
    return retry
      ? { ...retry, ...common }
      : { status: "ready" as const, ...common };
  };
  const closing = () => new RequestError(name + " intake is closing.", 409);
  const worker = Effect.gen(function* () {
    let attempts = 0;
    while (open) {
      yield* Queue.take(wake);
      while (open && !reservation && busy()) {
        if (!pending && queue.length) {
          pending = queue.shift()!;
          queued -= weight(pending);
        }
        retryAt = undefined;
        const result = yield* Effect.result(
          workflow(
            Effect.gen(function* () {
              if (dirty) {
                yield* markers.save(orm, { active: true, gap });
                if (!open) return;
                dirty = false;
              }
              if (open && pending) yield* options.admit(pending);
            }),
          ),
        );
        // A commit already in progress can settle after close. Its tail and
        // any outstanding acknowledgements now belong to the finalizer.
        if (!open) return;
        if (result._tag === "Failure") {
          const error = result.failure;
          if (!(error instanceof AutomationInputAdmissionError)) {
            const delay = Math.min(60000, 5000 * 2 ** Math.min(attempts++, 4));
            retryAt = Date.now() + delay;
            yield* Effect.sleep(delay);
            continue;
          }
          if (pending) {
            const cause = options.loss(pending, error.reason);
            if (cause) latch(cause);
            settle?.(pending, error);
          }
        } else if (pending) settle?.(pending);
        pending = undefined;
        attempts = 0;
      }
      if (!busy()) drained.openUnsafe();
    }
  });

  // Scope close fences offers and rejects outstanding receipts, interrupts
  // the consumer, then records the gap. A failed final write leaves the
  // startup marker active so reopening still requires acknowledgement.
  yield* Effect.acquireRelease(markers.save(orm, { active: true, gap }), () =>
    markers.save(orm, { active: false, gap }).pipe(
      Effect.timeout(1000),
      Effect.catch(() =>
        Effect.logWarning(name + " intake retained its active marker"),
      ),
    ),
  );
  const fence = () => {
    open = false;
    drained.openUnsafe();
    if (pending || queue.length) gap ??= newGap({ reason: "restart" });
    if (pending) settle?.(pending, closing());
    for (const item of queue) settle?.(item, closing());
    pending = undefined;
    queue.length = 0;
    queued = 0;
    retryAt = undefined;
  };
  yield* worker.pipe(
    // Only the owner may interrupt the feed. An admission that interrupts
    // itself while the feed is open still owes its caller an acknowledgement.
    Effect.catchCauseIf(
      (cause) => open && Cause.hasInterrupts(cause),
      () => Effect.die(new Error(name + " admission interrupted unexpectedly")),
    ),
    forkLiveConsumer(
      name + " intake",
      (_, delay) => {
        if (!open) return;
        retryAt = Date.now() + delay;
        signal();
      },
      { fence, timeoutMs: 1000 },
    ),
  );

  const resuming = projectionWriter(orm, name + " intake resume");
  const resume = (gapId: string) =>
    workflow(
      Effect.gen(function* () {
        yield* Effect.acquireUseRelease(
          // Reserve before waiting for SQL. Another request for the same
          // gap must fail immediately, even while this one waits for commit.
          Effect.suspend(() => {
            if (!open || !gap || gap.id !== gapId || busy())
              return Effect.fail(
                new RequestError(
                  `Wait for retained ${name} events to drain, then refresh and resume the current gap.`,
                  409,
                ),
              );
            reservation = gap;
            drained.closeUnsafe();
            return Effect.succeed(gap);
          }),
          (reviewed) =>
            resuming.transaction(({ project }) =>
              Effect.gen(function* () {
                if (!open) return yield* Effect.fail(closing());
                if (gap !== reviewed) return;
                yield* markers.save(orm, { active: true, gap: null });
                yield* project(() => {
                  if (open && gap === reviewed) gap = null;
                });
              }),
            ),
          () =>
            Effect.sync(() => {
              reservation = undefined;
              if (open) signal();
            }),
        );
        if (!open) return yield* Effect.fail(closing());
        return snapshot();
      }),
    );

  return {
    offer,
    snapshot,
    resume,
    latch,
    get open() {
      return open;
    },
    get gap() {
      return gap;
    },
    drain: drained.await.pipe(
      Effect.timeout(1000),
      Effect.catch(() => Effect.void),
    ),
  };
});
