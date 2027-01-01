import { alertTiming } from "@stream3/contracts/editor/motion";
import { type OverlayLayer, type AlertPresentation } from "@stream3/contracts";
import type confetti from "canvas-confetti";
import { animationSpec } from "./animation";

/** Owns the animations, deadlines and particles for one presentation. */
export function presentAlert({
  node,
  fire,
  layer,
  timeline,
  onPhase,
  onComplete,
}: {
  node: Pick<HTMLElement, "animate">;
  fire: confetti.CreateTypes;
  layer: OverlayLayer;
  timeline?: Pick<
    AlertPresentation,
    "startedAt" | "entranceMs" | "holdMs" | "exitMs"
  >;
  onPhase: (phase: "entering" | "celebrating" | "exiting") => void;
  onComplete: () => void;
}) {
  const config = animationSpec(layer);
  const entrance = node.animate(
    config?.frames ?? [{ opacity: 0 }, { opacity: 1 }],
    {
      ...(config?.options ?? {
        duration: 600,
        easing: "ease-out",
        fill: "both",
      }),
      iterations: 1,
      direction: "normal",
    },
  );
  // Preview starts after media is ready; broadcast always seeks the host clock.
  const timing = timeline ?? { ...alertTiming(layer), startedAt: Date.now() };
  const elapsed = Math.max(0, Date.now() - timing.startedAt);
  entrance.currentTime = elapsed;
  const exit = node.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration: timing.exitMs,
    delay: timing.entranceMs + timing.holdMs,
    fill: "forwards",
  });
  exit.currentTime = elapsed;
  onPhase(
    elapsed < timing.entranceMs
      ? "entering"
      : elapsed < timing.entranceMs + timing.holdMs
        ? "celebrating"
        : "exiting",
  );
  // Late joins seek the animation without replaying an already-passed burst.
  const burst =
    elapsed < timing.entranceMs
      ? setTimeout(() => {
          onPhase("celebrating");
          if (layer.alert?.confetti)
            void fire({
              particleCount: 180,
              spread: 360,
              startVelocity: 38,
              gravity: 0.8,
              ticks: 220,
              scalar: 1.25,
              origin: {
                x: (layer.x + layer.width / 2) / 1920,
                y: (layer.y + layer.height * 0.4) / 1080,
              },
              colors: [
                "#b6ee69",
                "#22d3ee",
                "#a78bfa",
                "#f472b6",
                "#fbbf24",
                "#ffffff",
              ],
            });
        }, timing.entranceMs - elapsed)
      : undefined;
  const exitPhase = setTimeout(
    () => onPhase("exiting"),
    Math.max(0, timing.entranceMs + timing.holdMs - elapsed),
  );
  const end = setTimeout(
    () => {
      onComplete();
    },
    Math.max(0, timing.entranceMs + timing.holdMs + timing.exitMs - elapsed),
  );
  return () => {
    entrance.cancel();
    exit.cancel();
    clearTimeout(burst);
    clearTimeout(exitPhase);
    clearTimeout(end);
    fire.reset();
  };
}
