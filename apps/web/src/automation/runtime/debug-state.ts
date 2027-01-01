import type {
  AutomationDebugRequest,
  AutomationDebugResult,
} from "@stream3/contracts";
export type DebugSnapshot = {
  request: AutomationDebugRequest;
  result: AutomationDebugResult;
};
export type DebugState =
  | { type: "idle"; generation: number }
  | {
      type: "pending";
      generation: number;
      request: AutomationDebugRequest;
      previous?: DebugSnapshot;
    }
  | { type: "ready"; generation: number; snapshot: DebugSnapshot }
  | {
      type: "error";
      generation: number;
      message: string;
      previous?: DebugSnapshot;
    };
export const debugSnapshot = (state: DebugState): DebugSnapshot | undefined =>
  state.type === "ready"
    ? state.snapshot
    : state.type === "idle"
      ? undefined
      : state.previous;
export type DebugEvent =
  | { type: "reset" }
  | { type: "request"; request: AutomationDebugRequest }
  | { type: "resolve"; generation: number; result: AutomationDebugResult }
  | { type: "reject"; generation: number; message: string };
export function transitionDebug(
  state: DebugState,
  event: DebugEvent,
): DebugState {
  switch (event.type) {
    case "reset":
      return { type: "idle", generation: state.generation + 1 };
    case "request":
      return {
        type: "pending",
        generation: state.generation + 1,
        request: event.request,
        previous: debugSnapshot(state),
      };
    case "resolve":
      return state.type === "pending" && state.generation === event.generation
        ? {
            type: "ready",
            generation: state.generation,
            snapshot: { request: state.request, result: event.result },
          }
        : state;
    case "reject":
      return state.type === "pending" && state.generation === event.generation
        ? {
            type: "error",
            generation: state.generation,
            message: event.message,
            previous: state.previous,
          }
        : state;
  }
}
