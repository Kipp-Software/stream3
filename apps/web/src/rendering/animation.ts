import type { OverlayLayer } from "@stream3/contracts";
import { presets } from "@stream3/contracts/editor/motion";

function layerMotion(layer: OverlayLayer) {
  return layer.animation === "none"
    ? null
    : (layer.motion ?? presets[layer.animation]);
}

// Only the document participates in effect identity. Browser timing may contain Infinity.
export const animationKey = (layer: OverlayLayer) =>
  JSON.stringify(layerMotion(layer));
export function animationSpec(layer: OverlayLayer) {
  const motion = layerMotion(layer);
  if (!motion) return null;
  return {
    frames: motion.keyframes.map((f) => ({
      offset: f.offset,
      transform: `translate(${f.x}px, ${f.y}px) rotate(${f.rotate}deg) scale(${f.scale})`,
      opacity: f.opacity,
    })),
    options: {
      duration: motion.duration,
      delay: motion.delay,
      iterations: motion.iterations || Infinity,
      easing: motion.easing,
      direction: motion.direction,
      fill: "both" as const,
    },
  };
}
