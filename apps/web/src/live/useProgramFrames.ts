import { useLayoutEffect, useState } from "react";
import type { ApiOutput } from "@stream3/contracts";
import type { Request } from "./shared";
import { ProgramPicture } from "./program-picture";

type Frame = Pick<ApiOutput<"/api/live/preview">, "scene">;
type Preview =
  | { state: "waiting"; frame: null }
  | { state: "playing"; frame: Frame }
  | { state: "paused"; frame: Frame; since: number }
  | { state: "failed"; frame: Frame | null; since: number; message: string };
const waiting = { state: "waiting", frame: null } as const;
const interval = 1000 / 12;

export function useProgramFrames(
  session: string | null,
  request: Request,
  visible: boolean,
) {
  const [previous, setPrevious] = useState(session);
  const [preview, setPreview] = useState<Preview>(waiting);
  const [picture] = useState(() => new ProgramPicture());
  if (previous !== session) {
    setPrevious(session);
    setPreview(waiting);
  }
  const paused = preview.state === "paused";
  if (!visible && !paused && preview.state !== "waiting") setPreview(waiting);
  useLayoutEffect(() => () => picture.clear(), [session, picture]);

  // Read the program mix continuously through a transition. Switching scenes
  // doesn't change the session and mustn't cancel frames from the blend.
  useLayoutEffect(() => {
    if (session === null || paused) return;
    if (!visible) {
      picture.clear();
      return;
    }
    let stopped = false;
    let frozen = false;
    let failures = 0;
    let canSkip = false;
    let playingScene: string | undefined;
    let timer: ReturnType<typeof setTimeout>;
    let pending: AbortController | undefined;
    const suspended = () => stopped || frozen || document.hidden;
    async function read() {
      if (pending || suspended()) return;
      const started = performance.now();
      const controller = new AbortController();
      pending = controller;
      const deadline = setTimeout(() => controller.abort("timeout"), 2000);
      try {
        const frame = await request(
          "/api/live/preview",
          {},
          {
            signal: controller.signal,
          },
        );
        controller.signal.throwIfAborted();
        canSkip = false;
        await picture.show(frame.image, controller.signal);
        controller.signal.throwIfAborted();
        failures = 0;
        canSkip = true;
        // React owns the label and status. Pixels do not trigger a render.
        if (playingScene !== frame.scene) {
          playingScene = frame.scene;
          setPreview({ state: "playing", frame: { scene: frame.scene } });
        }
      } catch (error) {
        const timeout = controller.signal.reason === "timeout";
        if (suspended() || (controller.signal.aborted && !timeout)) return;
        // If a single sample misses its render tick, keep showing the last
        // good frame through the next tick. Never queue a catch-up request.
        const skip =
          canSkip && !timeout && performance.now() - started < interval;
        canSkip = false;
        if (skip) return;
        playingScene = undefined;
        failures++;
        const message = timeout
          ? "The production engine took too long to send a frame."
          : error instanceof Error
            ? error.message
            : "Preview unavailable.";
        const since = Date.now();
        setPreview((current) =>
          current.state === "paused"
            ? current
            : {
                state: "failed",
                message,
                since: current.state === "failed" ? current.since : since,
                frame: current.frame,
              },
        );
      } finally {
        clearTimeout(deadline);
        pending = undefined;
        if (!suspended()) {
          const delay = failures
            ? Math.min(4000, 500 * 2 ** (failures - 1))
            : Math.max(0, interval - (performance.now() - started));
          timer = setTimeout(read, Math.ceil(delay));
        }
      }
    }
    function visibility() {
      clearTimeout(timer);
      if (suspended()) {
        pending?.abort();
        canSkip = false;
        playingScene = undefined;
        picture.clear();
        setPreview(waiting);
      } else if (!pending) {
        failures = 0;
        void read();
      }
    }
    function freeze() {
      frozen = true;
      visibility();
    }
    function resume() {
      frozen = false;
      visibility();
    }
    document.addEventListener("visibilitychange", visibility);
    document.addEventListener("freeze", freeze);
    document.addEventListener("resume", resume);
    timer = setTimeout(read, 0);
    return () => {
      stopped = true;
      clearTimeout(timer);
      pending?.abort();
      document.removeEventListener("visibilitychange", visibility);
      document.removeEventListener("freeze", freeze);
      document.removeEventListener("resume", resume);
    };
  }, [session, paused, request, picture, visible]);

  function toggle() {
    const since = Date.now();
    setPreview((current) => {
      if (current.state === "paused")
        return { state: "playing", frame: current.frame };
      if (current.state !== "playing") return current;
      return { state: "paused", frame: current.frame, since };
    });
  }
  return { preview, toggle, picture };
}
