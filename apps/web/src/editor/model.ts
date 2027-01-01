import { layer as makeLayer, type LayerOf } from "@stream3/contracts";

import { frame } from "@stream3/contracts/editor/motion";
export { frame, presets } from "@stream3/contracts/editor/motion";

export function editableTarget(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    !!target.closest('input,textarea,select,[contenteditable="true"]')
  );
}

/** A reusable alert recipe, authored entirely in the public overlay document model. */
export function celebratingCatAlert(id: string): LayerOf<"alert"> {
  return makeLayer(id, {
    kind: "alert",
    name: "Subscription alert",
    source: "/media/stream3.png",
    fit: "contain",
    x: 1240,
    y: 160,
    width: 480,
    height: 450,
    fontSize: 30,
    fill: "transparent",
    color: "#ffffff",
    text: "🎉 {name} just subscribed!",
    animation: "custom",
    motion: {
      duration: 1200,
      delay: 0,
      iterations: 1,
      easing: "ease-out",
      direction: "normal",
      keyframes: [
        frame(0, { x: -1800, y: 180, scale: 0.5, rotate: -18, opacity: 0 }),
        frame(1),
      ],
    },
    alert: { event: "subscription", confetti: true, holdMs: 4500 },
  });
}
