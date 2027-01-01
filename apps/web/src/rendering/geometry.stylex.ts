import * as stylex from "@stylexjs/stylex";
import { type } from "../ui/tokens.stylex";
export const geometryStyles = stylex.create({
  layer: {
    position: "absolute",
    display: "flex",
    alignItems: "center",
    whiteSpace: "pre-wrap",
    lineHeight: 1.24,
    touchAction: "none",
    fontFamily: type.family,
    userSelect: "none",
  },
  box: (left: number, top: number, width: number, height: number) => ({
    left,
    top,
    width,
    height,
  }),
  passive: { pointerEvents: "none" },
});

export const layerStyles = stylex.create({
  text: { fontWeight: 600, letterSpacing: "-0.02em" },
  rect: {},
  ellipse: {},
  frame: {},
  "obs-source": {},
  supporters: {},
  counter: {},
  timer: {},
  progress: { justifyContent: "center" },
  alert: { justifyContent: "center", fontWeight: 500 },
  image: {},
  chat: {},
  plugin: {},
});
