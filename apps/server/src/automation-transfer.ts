import * as Effect from "effect/Effect";
import type {
  AutomationActivation,
  AutomationActivationReceipt,
} from "@stream3/contracts";
import type { Workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import { forkTransferWorker, transferAttempt } from "./transfer-worker.ts";
import type { makeAutomationDeploymentRequests } from "./automation-deployment-requests.ts";

/** Only immutable deployment requests are automatically retried across a lost
 * acknowledgement. Ordinary show commands never use this retry policy. */
export const makeAutomationTransfer = Effect.fn(function* (options: {
  requests: Effect.Success<ReturnType<typeof makeAutomationDeploymentRequests>>;
  deploy: (
    request: AutomationActivation,
  ) => Workflow<AutomationActivationReceipt>;
  changed: () => void;
}) {
  yield* forkTransferWorker(
    Effect.gen(function* () {
      const request = yield* options.requests.pending();
      if (!request) {
        yield* options.requests.wait;
        return true;
      }
      const changed = Effect.sync(options.changed);
      return yield* transferAttempt(
        request.operationId,
        options.deploy(request).pipe(
          Effect.timeoutOrElse({
            duration: "15 seconds",
            orElse: () =>
              Effect.fail(new RequestError("Live deployment timed out", 503)),
          }),
          // A mismatched immutable receipt requires explicit review and retry.
          Effect.flatMap((receipt) =>
            options.requests.acknowledge(request, receipt),
          ),
        ),
        () => changed,
        (error) =>
          options.requests
            .failed(request, error.message)
            .pipe(Effect.andThen(changed)),
      );
    }),
  );
});
