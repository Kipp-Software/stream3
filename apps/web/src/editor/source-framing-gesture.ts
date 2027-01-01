import { createFrameUpdate } from "./frame-update";
import {
  defaultSourceFraming,
  panSourceFraming,
  type SourceFraming,
  type SourceLayer,
  type SourceSize,
} from "./obs-source-preview";

type Target = {
  layer: SourceLayer;
  change: (framing: SourceFraming) => void;
  begin?: () => void;
  end?: () => void;
};
type Drag = {
  pointerId: number;
  x: number;
  y: number;
  width: number;
  height: number;
  frame: SourceSize;
  mode: "feed" | "map";
};
type Gesture =
  | { type: "idle" }
  | ({ type: "dragging"; target: Target } & Drag)
  | {
      type: "wheeling";
      target: Target;
      framing: SourceFraming;
      timer: ReturnType<typeof setTimeout>;
    };

/** Own the frame queue, wheel timer and history boundary as one gesture lifecycle. */
export function createSourceFramingGesture(updates = createFrameUpdate()) {
  let state: Gesture = { type: "idle" };
  const finish = () => {
    const previous = state;
    state = { type: "idle" };
    if (previous.type === "idle") return;
    if (previous.type === "wheeling") clearTimeout(previous.timer);
    // Flush before ending history, including cancellation, blur and unmount.
    updates.flush();
    previous.target.end?.();
  };
  return {
    get dragging() {
      return state.type === "dragging";
    },
    startDrag(target: Target, drag: Drag) {
      finish();
      target.begin?.();
      state = { type: "dragging", target, ...drag };
    },
    move(pointerId: number, x: number, y: number) {
      if (state.type !== "dragging" || state.pointerId !== pointerId) return;
      const start = state;
      const next = panSourceFraming(
        start.target.layer,
        start.frame,
        (x - start.x) / start.width,
        (y - start.y) / start.height,
        start.mode,
      );
      updates.schedule(() => start.target.change(next));
    },
    wheel(target: Target, delta: number) {
      if (state.type === "dragging") return;
      const previous = state;
      const current = previous.type === "wheeling" ? previous.target : target;
      const framing =
        previous.type === "wheeling"
          ? previous.framing
          : (target.layer.obsSource.framing ?? defaultSourceFraming);
      if (previous.type === "wheeling") clearTimeout(previous.timer);
      else current.begin?.();
      const next = {
        ...framing,
        zoom: Math.max(
          1,
          Math.min(
            4,
            framing.zoom *
              Math.exp(-Math.max(-100, Math.min(100, delta)) * 0.002),
          ),
        ),
      };
      state = {
        type: "wheeling",
        target: current,
        framing: next,
        timer: setTimeout(finish, 180),
      };
      updates.schedule(() => current.change(next));
    },
    finish,
    dispose() {
      finish();
      updates.cancel();
    },
  };
}
