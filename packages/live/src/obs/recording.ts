import { setTimeout as delay } from "node:timers/promises";
import { EngineRequestError } from "./client.ts";
import {
  ObsAutomationError,
  acknowledgedObsCommand,
} from "./automation-command.ts";
import type { ObsRequests } from "./client.ts";

/** The recording owner knows whether a write was dispatched or explicitly rejected. */
export class ObsRecordingError extends ObsAutomationError {}

/** One write, followed only by bounded reads: OBS acknowledges pause before it settles. */
export async function setRecordingPaused(
  client: ObsRequests,
  paused: boolean,
  check: () => void,
  signal: AbortSignal,
  onAttempt: () => void,
  onConfirmed: (result: {
    confirmed: boolean;
    recording: boolean;
    recording_paused: boolean;
    changed: boolean;
  }) => void,
  onRejected: (error: ObsAutomationError) => void,
) {
  const status = async (initial: boolean) => {
    check();
    const value = await client.call("GetRecordStatus");
    if (
      typeof value.outputActive !== "boolean" ||
      typeof value.outputPaused !== "boolean"
    )
      throw new ObsRecordingError(
        initial ? "failure" : "unknown",
        "The production engine returned an invalid recording status.",
      );
    return value;
  };
  const confirm = (changed: boolean) => {
    const result = {
      confirmed: true,
      recording: true,
      recording_paused: paused,
      changed,
    };
    onConfirmed(result);
    return result;
  };
  const initial = await status(true);
  check();
  if (!initial.outputActive)
    throw new ObsRecordingError(
      "failure",
      "Start a recording before pausing or resuming it.",
    );
  if (initial.outputPaused === paused) return confirm(false);
  check();
  try {
    await client.call(
      paused ? "PauseRecord" : "ResumeRecord",
      undefined,
      onAttempt,
    );
  } catch (error) {
    if (
      error instanceof EngineRequestError &&
      error.code >= 200 &&
      error.code < 1000
    ) {
      const failure = new ObsRecordingError(
        "failure",
        "The production engine rejected the recording change. Check its recording state and output settings.",
      );
      onRejected(failure);
      throw failure;
    }
    throw error;
  }
  while (true) {
    const observed = await status(false);
    if (observed.outputActive && observed.outputPaused === paused)
      return confirm(true);
    check();
    if (!observed.outputActive)
      throw new Error(
        "Recording stopped before the pause state was confirmed.",
      );
    await delay(100, undefined, { signal });
  }
}

export async function createRecordingChapter(
  client: ObsRequests,
  chapterName: string,
  checkConnection: () => void,
  onAttempt: () => void,
  onAcknowledged: (result: {
    success: boolean;
    acknowledged: boolean;
    chapter_name: string;
  }) => void,
  onRejected: (error: ObsAutomationError) => void,
) {
  await acknowledgedObsCommand(
    (attempt) => client.call("CreateRecordChapter", { chapterName }, attempt),
    checkConnection,
    "The production engine rejected the chapter. Start recording and choose a recording format that supports chapters, such as Hybrid MP4, in output settings.",
    onAttempt,
    () =>
      onAcknowledged({
        success: true,
        acknowledged: true,
        chapter_name: chapterName,
      }),
    onRejected,
    async () => {
      if (!chapterName.trim() || chapterName.length > 2000)
        throw new ObsAutomationError(
          "failure",
          "Enter a chapter name of 1–2000 characters.",
        );
      const status = await client.call("GetRecordStatus");
      checkConnection();
      if (status.outputActive !== true)
        throw new ObsAutomationError(
          "failure",
          "Start a recording before adding a chapter.",
        );
    },
  );
  return { success: true, acknowledged: true, chapter_name: chapterName };
}
