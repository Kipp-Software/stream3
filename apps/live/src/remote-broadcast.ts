import { createHash } from "node:crypto";
import type {
  ApiInput,
  MultistreamState,
  ObsState,
  RemoteCommand,
  RemoteState,
} from "@stream3/contracts";

type Review = RemoteState["broadcast"];
type Stream = Extract<RemoteCommand, { type: "stream" }>;
type Command = Extract<
  ApiInput<"/api/multistream/command">,
  { action: "start" | "stop" }
>;

type Planned<C extends Command = Command> = C extends Command
  ? Omit<C, "id" | "issuedAt">
  : never;

/** A paired device gets a status and an opaque review, never account names,
 * keys or destinations. Starting a later show or changing the configuration
 * invalidates a confirmation already open on the phone. */
export function remoteBroadcast(
  state: MultistreamState,
  obs: ObsState,
  recovery: boolean,
) {
  const unavailable = (state: Review["state"]) => ({
    status: { state, review: null },
    command: undefined,
  });
  const { attemptId, session, config } = state;
  const available = (status: Review["state"], command: Planned) => {
    const review = createHash("sha256")
      .update(
        JSON.stringify([command, obs.connectionToken, obs.streamObservationId]),
      )
      .digest("hex");
    return { status: { state: status, review }, command };
  };
  switch (session.state) {
    case "observed":
    case "failed":
      return unavailable("review");
    case "starting":
    case "stopping":
      return unavailable(session.state);
    case "idle":
      if (recovery || obs.streaming || !obs.connected || obs.error)
        return unavailable("review");
      if (!config.destinations.some((destination) => destination.enabled))
        return unavailable("unconfigured");
      return available("idle", {
        action: "start",
        review: { attemptId, revision: config.revision },
      });
    case "active": {
      // A relay-only show has no primary engine stream. The executor can still
      // retire its own outputs while the dashboard's observer reconnects.
      const sending = Object.values(state.destinations).some(
        (d) => d.state === "sending",
      );
      return available(sending ? "sending" : "active", {
        action: "stop",
        review: {
          attemptId,
          state: "active",
          output:
            !obs.connected || obs.error
              ? { state: "unavailable" }
              : obs.streaming
                ? { state: "active", sessionId: obs.streamSessionId ?? null }
                : { state: "idle" },
        },
      });
    }
  }
}

export function reviewedRemoteCommand(
  current: ReturnType<typeof remoteBroadcast>,
  input: Stream,
): Command | undefined {
  if (
    input.expectedStream ||
    !current.command ||
    current.status.review !== input.expectedBroadcast ||
    input.value !== (current.command.action === "start")
  )
    return;
  return { id: input.id, issuedAt: input.issuedAt, ...current.command };
}
