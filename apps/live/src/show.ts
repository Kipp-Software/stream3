import type { MultistreamState } from "@stream3/contracts";

export type ShowObservation = {
  live?: boolean;
  sessionId?: string;
  durationMs?: number;
};

type Delivery = Pick<
  MultistreamState,
  "session" | "destinations" | "attemptId"
>;

/** Only the worker knows whether a managed destination is delivering. An
 * idle worker leaves independent primary observation to the native engine. */
export function managedShow(
  state: Delivery,
  recovery: boolean,
): ShowObservation | undefined {
  switch (state.session.state) {
    case "observed":
    case "idle":
    case "failed":
      return recovery ? {} : undefined;
    case "starting":
    case "stopping":
      return {};
    case "active": {
      const routes = Object.values(state.destinations);
      if (
        routes.some((route) => route.state === "sending" && route.bytesSent > 0)
      )
        return {
          live: true,
          sessionId: state.attemptId,
          durationMs: state.session.durationMs,
        };
      // A reconnect must not admit offline-only actions or reset first chat.
      return routes.every(
        (route) => route.state === "idle" || route.state === "failed",
      )
        ? { live: false }
        : {};
    }
  }
}

/** Follow confirmed delivery, not individual encoders. Adopting a running
 * worker establishes a baseline without replaying its start announcements. */
export function streamTransitions(emit: (active: boolean) => void) {
  let initial = true;
  let active: string | undefined;
  return (state: Delivery, recovery: boolean) => {
    const show = managedShow(state, recovery);
    const live = show ? show.live : state.session.state === "observed";
    // A pending start, reconnect or unconfirmed stop is not an edge.
    if (live === undefined) return;
    const next = live ? state.attemptId : undefined;
    if (!initial && next !== active) {
      if (active) emit(false);
      if (next) emit(true);
    }
    initial = false;
    active = next;
  };
}
