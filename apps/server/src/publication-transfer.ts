import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import type { Workflow } from "@stream3/workflows";
import { forkTransferWorker, transferAttempt } from "./transfer-worker.ts";
import type { publicationClient } from "@stream3/live/publication-client";
import { notifyStudioChange, type Store } from "./store.ts";

/** Studio owns transfer scheduling only. Closing this scope cancels its network
 * requests; live activation and playback have independent process lifetimes. */
export const makePublicationTransfer = Effect.fn(function* (options: {
  store: Store;
  client: Pick<ReturnType<typeof publicationClient>, "transfer">;
  asset: (id: string) => Workflow<Uint8Array>;
  changed: () => void;
}) {
  const wakes = yield* Queue.sliding<void>(1);
  const wake = () => {
    Queue.offerUnsafe(wakes, undefined);
  };
  const requests = options.store.publicationRequests;
  yield* Effect.acquireRelease(
    Effect.sync(() => options.store.subscribePublications(wake)),
    (unsubscribe) => Effect.sync(unsubscribe),
  );
  yield* forkTransferWorker(
    Effect.gen(function* () {
      const pending = yield* requests.pending();
      let complete = true;
      for (const request of pending) {
        const settled = yield* transferAttempt(
          request.operationId,
          Effect.suspend(() => options.client.transfer(request, options.asset)),
          (receipt) =>
            options.store
              .acknowledgePublication(receipt, options.changed)
              .pipe(Effect.asVoid),
          (error) =>
            requests
              .failed(request, error.message, error.status === 422)
              .pipe(
                Effect.andThen(
                  Effect.sync(() => notifyStudioChange(options.changed)),
                ),
              ),
        );
        if (!settled) complete = false;
      }
      if (complete) yield* Queue.take(wakes);
      return complete;
    }),
  );
});
