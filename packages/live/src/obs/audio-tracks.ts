import type { ObsRequests } from "./client.ts";
import {
  ObsAutomationError,
  acknowledgedObsCommand,
} from "./automation-command.ts";

/** OBS merges supplied track keys; never send a stale full track map. */
export async function setInputAudioTrack(
  client: ObsRequests,
  operation: {
    name: string;
    track: number;
    state: "active" | "inactive" | "toggle";
  },
  checkConnection: () => void,
  onAttempt: () => void,
  onAcknowledged: (result: {
    acknowledged: boolean;
    track: number;
    enabled: boolean;
  }) => void,
  onRejected: (error: ObsAutomationError) => void,
) {
  let enabled = operation.state === "active";
  const key = String(operation.track);
  await acknowledgedObsCommand(
    (attempt) =>
      client.call(
        "SetInputAudioTracks",
        {
          inputName: operation.name,
          inputAudioTracks: { [key]: enabled },
        },
        attempt,
      ),
    checkConnection,
    "The production engine rejected the audio track change. Choose an available input that supports audio.",
    onAttempt,
    () =>
      onAcknowledged({ acknowledged: true, track: operation.track, enabled }),
    onRejected,
    async () => {
      if (operation.state !== "toggle") return;
      const value = await client.call("GetInputAudioTracks", {
        inputName: operation.name,
      });
      checkConnection();
      const current = value.inputAudioTracks[key];
      if (typeof current !== "boolean")
        throw new ObsAutomationError(
          "failure",
          "The production engine returned an invalid audio track state.",
        );
      enabled = !current;
    },
  );
  return { acknowledged: true, track: operation.track, enabled };
}
