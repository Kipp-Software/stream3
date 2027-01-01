import { setTimeout as delay } from "node:timers/promises";
import type { EngineResults } from "@stream3/contracts";
import type { ObsRequests } from "./client.ts";
import {
  ObsAutomationError,
  acknowledgedObsCommand,
} from "./automation-command.ts";

/** Acknowledgement is not output confirmation. Never retry a stream mutation. */
export async function setStreaming(
  client: ObsRequests,
  check: () => void,
  signal: AbortSignal,
  onAttempt: () => void,
  onConfirmed: (status: EngineResults["GetStreamStatus"]) => void,
  onRejected: (error: ObsAutomationError) => void,
  beforeChange?: () => Promise<void>,
  startExternal?: (onAttempt: () => void) => Promise<unknown>,
) {
  // Only the external controller can supply a start operation. Built-in
  // broadcasting always goes through the managed broadcast worker.
  const desired = startExternal !== undefined;
  const confirmed = async (initial: boolean) => {
    check();
    const value = await client.call("GetStreamStatus");
    if (
      typeof value.outputActive !== "boolean" ||
      typeof value.outputReconnecting !== "boolean"
    )
      throw new ObsAutomationError(
        initial ? "failure" : "unknown",
        "The production engine returned an invalid streaming status.",
      );
    // A validated post-write observation survives concurrent cancellation.
    if (initial) check();
    if (value.outputActive !== desired) return false;
    onConfirmed(value);
    return true;
  };
  if (await confirmed(true)) return;
  await acknowledgedObsCommand(
    startExternal ??
      ((attempt) => client.call("StopStream", undefined, attempt)),
    check,
    "The production engine rejected the streaming change. Check its output state and streaming configuration.",
    onAttempt,
    () => {},
    onRejected,
    beforeChange,
  );
  while (!(await confirmed(false))) {
    check();
    await delay(100, undefined, { signal });
  }
}
