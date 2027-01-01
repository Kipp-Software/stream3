import { setReplayBuffer } from "./replay.ts";
import type {
  AutomationObsOperation,
  AutomationFields,
  EngineResults,
} from "@stream3/contracts";
import type { ObsRequests } from "./client.ts";
import {
  ObsAutomationError,
  acknowledgedObsCommand,
} from "./automation-command.ts";
import { setActiveScene } from "./scene.ts";
import { setStreaming } from "./streaming.ts";
import { saveObsScreenshot } from "./screenshot.ts";
import { setInputAudioTrack } from "./audio-tracks.ts";
import {
  ObsRecordingError,
  setRecordingPaused,
  createRecordingChapter,
} from "./recording.ts";
type Operation =
  | Extract<
      AutomationObsOperation,
      {
        type:
          | "replay"
          | "stream-state"
          | "scene"
          | "audio-track"
          | "record-pause"
          | "record-chapter"
          | "media"
          | "screenshot";
      }
    >
  | { type: "stream-stop" };
/** One actual recording/media/audio command chain; an interrupted caller never frees pending engine work. */
export class ObsMediaCommands {
  private busy = false;
  constructor(
    private readonly client: ObsRequests,
    private readonly external?: {
      startStreaming: (onAttempt: () => void) => Promise<unknown>;
    },
  ) {}
  async execute(
    operation: Operation,
    checkConnection: () => void,
    cancellation?: AbortSignal,
    beforeStreamChange?: () => Promise<void>,
    onStreamConfirmed?: (status: EngineResults["GetStreamStatus"]) => void,
  ): Promise<AutomationFields> {
    const CommandError =
      operation.type === "record-pause"
        ? ObsRecordingError
        : ObsAutomationError;
    if (this.busy)
      throw new CommandError(
        "failure",
        "An engine command is still finishing. Wait before retrying.",
      );
    const deadline = new AbortController();
    const timer = setTimeout(
      () => deadline.abort(new Error("engine command deadline exceeded")),
      8000,
    );
    const signal = AbortSignal.any([
      deadline.signal,
      ...(cancellation ? [cancellation] : []),
    ]);
    const check = () => {
      signal.throwIfAborted();
      checkConnection();
    };
    let attempted = false;
    let replayAcknowledged = false;
    let observed: AutomationFields | undefined;
    let rejected: ObsAutomationError | undefined;
    const onRejected = (error: ObsAutomationError) => {
      rejected = error;
    };
    const onAttempt = () => {
      check();
      attempted = true;
    };
    const complete = (result: AutomationFields) => {
      observed = result;
    };
    this.busy = true;
    const work = (async () => {
      try {
        check();
        switch (operation.type) {
          case "replay":
            return await setReplayBuffer(
              this.client,
              operation.action,
              check,
              signal,
              onAttempt,
              complete,
              onRejected,
              () => {
                replayAcknowledged = true;
              },
            );
          case "scene":
            return await setActiveScene(
              this.client,
              operation.name,
              check,
              onAttempt,
              complete,
              onRejected,
            );
          case "stream-state":
          case "stream-stop": {
            if (operation.type === "stream-state" && !this.external)
              throw new ObsAutomationError(
                "failure",
                "Use the broadcast service to change streaming.",
              );
            const result: AutomationFields =
              operation.type === "stream-state"
                ? { acknowledged: true }
                : { confirmed: true };
            await setStreaming(
              this.client,
              check,
              signal,
              onAttempt,
              (status) => {
                onStreamConfirmed?.(status);
                complete(result);
              },
              onRejected,
              beforeStreamChange,
              operation.type === "stream-state" && operation.streaming
                ? this.external?.startStreaming
                : undefined,
            );
            return result;
          }
          case "screenshot":
            return await saveObsScreenshot(
              this.client,
              operation,
              check,
              onAttempt,
              complete,
              onRejected,
              this.external !== undefined,
            );
          case "audio-track":
            return await setInputAudioTrack(
              this.client,
              operation,
              check,
              onAttempt,
              complete,
              onRejected,
            );
          case "record-chapter":
            return await createRecordingChapter(
              this.client,
              operation.chapterName,
              check,
              onAttempt,
              complete,
              onRejected,
            );
          case "record-pause":
            return await setRecordingPaused(
              this.client,
              operation.paused,
              check,
              signal,
              onAttempt,
              complete,
              onRejected,
            );
          case "media":
            await acknowledgedObsCommand(
              (attempt) =>
                this.client.call(
                  "TriggerMediaInputAction",
                  {
                    inputName: operation.name,
                    mediaAction: operation.action,
                  },
                  attempt,
                ),
              check,
              "The production engine rejected the media action. Check that the selected input exists and supports media controls.",
              onAttempt,
              () => complete({ acknowledged: true }),
              onRejected,
            );
            return { acknowledged: true };
        }
      } finally {
        this.busy = false;
      }
    })();
    let abort!: () => void;
    try {
      return await Promise.race([
        work,
        new Promise<never>((_resolve, reject) => {
          abort = () => reject(signal.reason);
          signal.addEventListener("abort", abort, { once: true });
          if (signal.aborted) abort();
        }),
      ]);
    } catch (error) {
      if (observed) return observed;
      if (rejected) throw new CommandError(rejected.outcome, rejected.message);
      if (replayAcknowledged)
        throw new CommandError(
          "unknown",
          "The production engine acknowledged the replay-buffer request, but its resulting state was not confirmed. Check the production engine before retrying.",
        );
      if (error instanceof ObsAutomationError)
        throw new CommandError(error.outcome, error.message);
      throw new CommandError(
        attempted ? "unknown" : "failure",
        attempted
          ? "The production engine did not confirm the command. Check the production engine before retrying."
          : signal.aborted
            ? "engine command was cancelled before dispatch."
            : "engine command is unavailable. Check the connection, selected resource and supported requests.",
      );
    } finally {
      clearTimeout(timer);
      if (abort) signal.removeEventListener("abort", abort);
    }
  }
}
