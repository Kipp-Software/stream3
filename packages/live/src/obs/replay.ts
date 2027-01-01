import * as Schema from "effect/Schema";
import { setTimeout as delay } from "node:timers/promises";
import type { AutomationFields } from "@stream3/contracts";
import type { ObsRequests } from "./client.ts";
import {
  acknowledgedObsCommand,
  ObsAutomationError,
} from "./automation-command.ts";
const version = Schema.Struct({
  availableRequests: Schema.Array(
    Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(128)),
  ).check(Schema.isMaxLength(512)),
});
/** OBS exposes no request-correlated replay save completion or filename. */
export async function setReplayBuffer(
  client: ObsRequests,
  action: "start" | "stop" | "save",
  check: () => void,
  signal: AbortSignal,
  onAttempt: () => void,
  complete: (result: AutomationFields) => void,
  rejected: (error: ObsAutomationError) => void,
  accepted: () => void,
): Promise<AutomationFields> {
  check();
  const requests = Schema.decodeUnknownSync(version)(
    await client.call("GetVersion"),
  ).availableRequests;
  check();
  const mutation =
    action === "start"
      ? "StartReplayBuffer"
      : action === "stop"
        ? "StopReplayBuffer"
        : "SaveReplayBuffer";
  if (
    !requests.includes("GetReplayBufferStatus") ||
    !requests.includes(mutation)
  )
    throw new ObsAutomationError(
      "failure",
      "The production engine does not support the required replay-buffer requests. Refresh or update stream3.",
    );
  const active = action === "start";
  const status = async (initial: boolean) => {
    check();
    const value = await client.call("GetReplayBufferStatus");
    if (typeof value.outputActive !== "boolean")
      throw new ObsAutomationError(
        "failure",
        "The production engine returned an invalid replay-buffer status.",
      );
    if (!initial && value.outputActive === active) confirmed(true);
    return value.outputActive;
  };
  const confirmed = (changed: boolean) => {
    const result = {
      status: "accepted",
      active,
      confirmed: true,
      changed,
      acknowledged: changed,
    };
    complete(result);
    return result;
  };
  const initial = await status(true);
  check();
  if (action !== "save" && initial === active) return confirmed(false);
  if (action === "save" && !initial)
    throw new ObsAutomationError(
      "failure",
      "Start the replay buffer before saving a replay.",
    );
  const saved = { status: "accepted", acknowledged: true, replay_path: null };
  await acknowledgedObsCommand(
    (attempt) => client.call(mutation, undefined, attempt),
    check,
    "The production engine rejected the replay-buffer request. Check its output state and recording configuration.",
    onAttempt,
    () => {
      accepted();
      if (action === "save") complete(saved);
    },
    rejected,
  );
  if (action === "save") return saved;
  while (true) {
    const observed = await status(false);
    if (observed === active) return confirmed(true);
    check();
    await delay(100, undefined, { signal });
  }
}
