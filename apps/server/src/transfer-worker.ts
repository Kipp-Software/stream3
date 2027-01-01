import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import { superviseConsumer, type Workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";

/** Explicit refusals and invalid content require review. Transient failures
 * leave the original operation eligible for receipt reconciliation. */
export function transferAttempt<A>(
  operationId: string,
  send: Workflow<A>,
  acknowledge: (receipt: A) => Workflow<void>,
  refused: (error: RequestError) => Workflow<void>,
) {
  return send.pipe(
    Effect.matchEffect({
      onSuccess: acknowledge,
      onFailure: (error) =>
        error instanceof RequestError &&
        error.status < 500 &&
        error.status !== 408 &&
        error.status !== 429
          ? refused(error)
          : Effect.fail(error),
    }),
    Effect.as(true),
    Effect.catchCause((cause) => {
      if (Cause.hasInterrupts(cause)) return Effect.failCause(cause);
      if (Cause.hasDies(cause))
        return Effect.logError(
          "Studio transfer defect",
          { operationId },
          cause,
        ).pipe(Effect.as(false));
      // Avoid repeating untrusted response bodies or storage details on every scan.
      const failure = Cause.findErrorOption(cause);
      const status =
        failure._tag === "Some" && failure.value instanceof RequestError
          ? failure.value.status
          : "storage";
      return Effect.logWarning("Studio transfer pending", {
        operationId,
        status,
      }).pipe(Effect.as(false));
    }),
  );
}

/** One failed request must not starve other overlays. Rescan the durable outbox
 * after a partial pass or a worker failure. Scope interruption always wins. */
export const forkTransferWorker = (pass: Workflow<boolean>) =>
  Effect.forkScoped(
    Effect.forever(
      pass.pipe(
        Effect.flatMap((complete) =>
          complete ? Effect.void : Effect.sleep("1 second"),
        ),
      ),
    ).pipe(superviseConsumer("Studio transfer worker")),
  );
