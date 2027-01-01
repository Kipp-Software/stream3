import * as stylex from "@stylexjs/stylex";
import { colors, shape, space } from "./tokens.stylex";

export const selectionStyles = stylex.create({
  list: {
    position: "relative",
    isolation: "isolate",
    display: "flex",
    alignItems: "center",
    gap: space.xs,
    minWidth: 0,
  },
  option: { position: "relative", zIndex: 1 },
  indicator: {
    position: "absolute",
    pointerEvents: "none",
    zIndex: 0,
    backgroundColor: colors["--hover"],
    borderRadius: shape.control,
    transitionDuration: {
      default: "180ms",
      "@media (prefers-reduced-motion: reduce)": "0ms",
    },
    transitionTimingFunction: "ease-out",
  },
});
