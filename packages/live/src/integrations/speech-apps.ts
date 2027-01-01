import type { AutomationRuntimeFields } from "@stream3/contracts";
import { randomUUID } from "node:crypto";
import { OperationError } from "@stream3/workflows/errors";
import { invalid } from "./connector-values.ts";
import {
  accepted,
  stale,
  type Channel,
  type StudioClient,
  type Packet,
} from "./studio-channel.ts";

export function speakerClient({ exchange }: Channel): StudioClient {
  async function send(request: string, fields: Packet = {}) {
    const key = randomUUID();
    const response = await exchange(
      { request, id: key, ...fields },
      (p) => p.id === key,
      true,
    );
    if (response.status === "error")
      throw new OperationError(
        "failure",
        "Speaker.bot rejected the request. Check the selected voice and speaking mode.",
      );
    if (response.status !== "ok") invalid();
    return accepted;
  }
  return {
    start: async () => {},
    receive: () => {},
    async execute(op): Promise<AutomationRuntimeFields> {
      switch (op.type) {
        case "speakerbot-speak":
          return send("Speak", {
            message: op.message,
            voice: op.voice,
            badWordFilter: op.badWordFilter,
          });
        case "speakerbot-stop":
          return send("Stop");
        case "speakerbot-pause":
          return send("Pause");
        case "speakerbot-resume":
          return send("Resume");
        case "speakerbot-clear":
          return send("Clear");
        case "speakerbot-engine":
          return send(op.active ? "Enable" : "Disable");
        case "speakerbot-events":
          return send("Events", { state: op.active ? "on" : "off" });
        case "speakerbot-mode":
          return send("Mode", { mode: op.speakingMode });
        default:
          return stale();
      }
    },
  };
}
