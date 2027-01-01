import * as stylex from "@stylexjs/stylex";
import { colors } from "./tokens.stylex";

// Paint over the border so the entire ring fits even at a scrollport edge.
// Leave one pixel of an invalid field's border visible.
export const focusStyles = stylex.create({
  visible: {
    outline: {
      default: "none",
      ":focus-visible": `2px solid ${colors["--focus"]}`,
    },
    outlineOffset: { default: -2, ':is([aria-invalid="true"])': -3 },
  },
  within: {
    outline: {
      default: "none",
      ":focus-within": `2px solid ${colors["--focus"]}`,
    },
    outlineOffset: -2,
  },
  onAccent: {
    outline: {
      default: "none",
      ":focus-visible": "2px solid currentColor",
    },
    outlineOffset: -3,
  },
});
