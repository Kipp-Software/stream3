import type { LayerMotion, OverlayLayer } from "./overlay";
export const frame = (offset: number, patch = {}) => ({
  offset,
  x: 0,
  y: 0,
  scale: 1,
  rotate: 0,
  opacity: 1,
  ...patch,
});
export const presets: Record<string, LayerMotion> = {
  pulse: {
    duration: 3000,
    delay: 0,
    iterations: 0,
    easing: "ease-in-out",
    direction: "normal",
    keyframes: [frame(0), frame(0.5, { opacity: 0.55 }), frame(1)],
  },
  slide: {
    duration: 500,
    delay: 0,
    iterations: 1,
    easing: "ease-out",
    direction: "normal",
    keyframes: [frame(0, { x: -80, opacity: 0 }), frame(1)],
  },
  fade: {
    duration: 800,
    delay: 0,
    iterations: 1,
    easing: "ease",
    direction: "normal",
    keyframes: [frame(0, { opacity: 0 }), frame(1)],
  },
  spin: {
    duration: 3000,
    delay: 0,
    iterations: 0,
    easing: "linear",
    direction: "normal",
    keyframes: [frame(0), frame(1, { rotate: 360 })],
  },
  custom: {
    duration: 1000,
    delay: 0,
    iterations: 1,
    easing: "ease",
    direction: "normal",
    keyframes: [frame(0), frame(1)],
  },
};

export function alertTiming(layer: OverlayLayer) {
  const motion =
    layer.animation === "none"
      ? undefined
      : (layer.motion ?? presets[layer.animation]);
  return {
    entranceMs: motion ? motion.duration + motion.delay : 600,
    holdMs: layer.alert?.holdMs ?? 4000,
    exitMs: 500,
  };
}
