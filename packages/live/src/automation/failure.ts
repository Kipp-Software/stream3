import type { AutomationMutationProgress } from "@stream3/contracts";
import { PersistenceError } from "@stream3/workflows";
import { OperationError } from "@stream3/workflows/errors";
/** The action already ran. Failure to record it must not trigger another settlement. */
export class TerminalWriteError extends PersistenceError {}

export type AutomationFailure = {
  outcome: "failure" | "unknown";
  message: string;
  progress?: AutomationMutationProgress;
};
/** Use only when the operation owner knows whether dispatch could have changed external state. */
export class CategorizedAutomationFailure extends OperationError {
  constructor(
    readonly outcome: AutomationFailure["outcome"],
    message: string,
    readonly progress?: AutomationMutationProgress,
  ) {
    super(outcome, message);
  }
}
/** Untyped failures after external dispatch remain unknown; absence of an acknowledgement is never success. */
export function categorizeAutomationFailure(
  error: unknown,
  external: boolean,
): AutomationFailure {
  if (error instanceof OperationError)
    return {
      outcome: error.outcome,
      message: error.message.slice(0, 1600),
      ...(error instanceof CategorizedAutomationFailure && error.progress
        ? { progress: error.progress }
        : {}),
    };
  return {
    outcome: external ? "unknown" : "failure",
    message: (error instanceof Error ? error.message : String(error)).slice(
      0,
      1600,
    ),
  };
}
