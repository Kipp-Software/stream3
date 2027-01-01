import type { BroadcastSetup, DestinationStatus } from "@stream3/contracts";

// Matches the native lease: losing telemetry is not evidence of stopped media.
export const bridgeHealthDeadlineMs = 15_000;
type Observation =
  | { state: "waiting"; since: number }
  | { state: "available"; setup: BroadcastSetup; at: number }
  | { state: "unavailable"; since: number };
type Health =
  | { state: "unknown" | "expired" }
  | { state: "ready"; setup: BroadcastSetup; primary: DestinationStatus };

/** One owner per native lease; transport progress and freshness use monotonic time. */
export class BridgeHealth {
  private observation: Observation;
  private progress: { bytes: number; at: number } | null = null;
  constructor(private now = () => performance.now()) {
    this.observation = { state: "waiting", since: now() };
  }
  observe(setup: BroadcastSetup) {
    const at = this.now();
    if (!this.progress || this.progress.bytes !== setup.primary.bytes)
      this.progress = { bytes: setup.primary.bytes, at };
    this.observation = { state: "available", setup, at };
  }
  unavailable() {
    const previous = this.observation;
    this.observation = {
      state: "unavailable",
      since: previous.state === "available" ? previous.at : previous.since,
    };
  }
  read(): Health {
    const observation = this.observation;
    const at =
      observation.state === "available" ? observation.at : observation.since;
    if (this.now() - at >= bridgeHealthDeadlineMs) return { state: "expired" };
    if (observation.state !== "available") return { state: "unknown" };
    const { setup } = observation;
    const primary: DestinationStatus =
      setup.primary.state === "sending"
        ? this.progress &&
          this.now() - this.progress.at >= bridgeHealthDeadlineMs
          ? {
              state: "reconnecting",
              message: "Output is active but media delivery has stalled.",
            }
          : { state: "sending", bytesSent: setup.primary.bytes }
        : setup.primary.state === "reconnecting"
          ? { state: "reconnecting", message: "Reconnecting to Twitch." }
          : { state: setup.primary.state };
    return { state: "ready", setup, primary };
  }
}
