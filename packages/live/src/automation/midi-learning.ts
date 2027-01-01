import type { MidiLearningLease } from "@stream3/contracts";

type Learning = {
  status: "reserved" | "active";
  sessionId: string;
  expiresAt: number;
} | null;
type Transition<T = Learning> =
  | { type: "accepted"; state: T }
  | { type: "rejected"; message: string };

/** A single host-issued reservation fences activation. Revoked/expired tokens
 * cannot activate, and a delayed reservation never suppresses MIDI input. */
export function reserveMidiLearning(
  state: Learning,
  sessionId: string,
  now: number,
): Transition<NonNullable<Learning>> {
  if (state?.status === "active" && state.expiresAt > now)
    return {
      type: "rejected",
      message: "MIDI learning is already active in another panel",
    };
  return {
    type: "accepted",
    state: { status: "reserved", sessionId, expiresAt: now + 30000 },
  };
}
export function changeMidiLearning(
  state: Learning,
  sessionId: string,
  active: boolean,
  now: number,
): Transition {
  if (!active)
    return {
      type: "accepted",
      state: state?.sessionId === sessionId ? null : state,
    };
  if (!state || state.sessionId !== sessionId || state.expiresAt <= now)
    return {
      type: "rejected",
      message: "MIDI learning session expired or was cancelled. Start again.",
    };
  return { type: "accepted", state: { ...state, status: "active" } };
}
export function activeMidiLearning(
  state: Learning,
  now: number,
): MidiLearningLease | null {
  return state?.status === "active" && state.expiresAt > now
    ? { sessionId: state.sessionId, remainingMs: state.expiresAt - now }
    : null;
}
export type MidiLearning = Learning;
