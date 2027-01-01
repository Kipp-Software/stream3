import { OperationError } from "@stream3/workflows/errors";
import { EngineRequestError } from "./client.ts";
import type { AutomationMutationProgress } from "@stream3/contracts";

export class ObsAutomationError extends OperationError {
  constructor(
    readonly outcome: "failure" | "unknown",
    message: string,
    readonly progress?: AutomationMutationProgress,
  ) {
    super(outcome, message);
  }
}

/** Protocol codes are safe; arbitrary OBS/plugin comments may echo request secrets. */
export function obsRejectionDetails(error: EngineRequestError): string {
  const category = Math.floor(error.code / 100);
  const reason =
    category === 2
      ? "request is unavailable or the production engine is not ready"
      : category === 3
        ? "request parameters are missing"
        : category === 4
          ? "request parameter type or value is invalid"
          : category === 5
            ? "output or resource state does not permit the operation"
            : category === 6
              ? "resource is unavailable or has an incompatible type"
              : category === 7
                ? "The production engine could not execute the request"
                : "request rejected";
  return `Engine code ${error.code}: ${reason}.`;
}

/** Actual engine work only. The finite controller owner owns cancellation and admission. */
export async function acknowledgedObsCommand(
  dispatch: (onAttempt: () => void) => Promise<unknown>,
  check: () => void,
  rejection: string,
  onAttempt: () => void,
  onAcknowledged: () => void,
  onRejected: (error: ObsAutomationError) => void,
  prepare?: () => Promise<void>,
) {
  check();
  if (prepare) await prepare();
  check();
  try {
    await dispatch(onAttempt);
  } catch (error) {
    if (
      error instanceof EngineRequestError &&
      error.code >= 200 &&
      error.code < 1000
    ) {
      const failure = new ObsAutomationError(
        "failure",
        `${rejection} ${obsRejectionDetails(error)}`,
      );
      onRejected(failure);
      throw failure;
    }
    throw error;
  }
  // A received acknowledgement remains evidence even if the connection changed afterwards.
  onAcknowledged();
}
