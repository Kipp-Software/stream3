import { useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { Spinner } from "./Spinner";

export function useLoadingSpinner(loading: boolean, size = 14) {
  const [phase, setPhase] = useState<
    "idle" | "entering" | "active" | "exiting"
  >(loading ? "entering" : "idle");
  // Finish entry before exiting so fast requests still produce a complete motion.
  if (loading && (phase === "idle" || phase === "exiting"))
    setPhase("entering");
  if (!loading && phase === "active") setPhase("exiting");
  const visible = phase === "entering" || phase === "active";
  const spinner = phase !== "idle" && (
    <span
      aria-hidden="true"
      {...stylex.props(
        loadingStyles.indicator,
        phase === "entering" && loadingStyles.entering,
        phase === "active" && loadingStyles.active,
        phase === "exiting" && loadingStyles.exiting,
      )}
      onAnimationEnd={(event) => {
        if (event.target !== event.currentTarget) return;
        if (phase === "entering") setPhase(loading ? "active" : "exiting");
        if (phase === "exiting") setPhase("idle");
      }}
    >
      <Spinner size={size} />
    </span>
  );
  return { visible, spinner };
}

export function LoadingSpinner({
  loading,
  label,
  size = 14,
}: {
  loading: boolean;
  label: string;
  size?: number;
}) {
  const { spinner } = useLoadingSpinner(loading, size);
  return (
    <output
      aria-label={loading ? label : undefined}
      {...stylex.props(loadingStyles.slot)}
    >
      {spinner}
    </output>
  );
}
const enter = stylex.keyframes({
  from: { opacity: 0, transform: "translateY(10px)" },
  to: { opacity: 1, transform: "translateY(0)" },
});
const exit = stylex.keyframes({
  from: { opacity: 1, transform: "translateY(0)" },
  to: { opacity: 0, transform: "translateY(-10px)" },
});
const fadeIn = stylex.keyframes({ from: { opacity: 0 }, to: { opacity: 1 } });
const fadeOut = stylex.keyframes({ from: { opacity: 1 }, to: { opacity: 0 } });
const loadingStyles = stylex.create({
  slot: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    width: 16,
    height: 16,
    flexShrink: 0,
    overflow: "hidden",
  },
  indicator: {
    display: "flex",
    opacity: 0,
    animationDuration: {
      default: "160ms",
      "@media (prefers-reduced-motion: reduce)": "1ms",
    },
    animationTimingFunction: "ease-out",
    animationFillMode: "both",
  },
  entering: {
    animationName: {
      default: enter,
      "@media (prefers-reduced-motion: reduce)": fadeIn,
    },
  },
  active: { opacity: 1 },
  exiting: {
    animationName: {
      default: exit,
      "@media (prefers-reduced-motion: reduce)": fadeOut,
    },
  },
});
