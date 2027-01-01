import * as stylex from "@stylexjs/stylex";
import { compactControl, controls } from "./tokens.stylex";
export const singleLine = stylex.create({
  default: { height: controls.height, paddingBlock: 0 },
  small: {
    height: compactControl.height,
    paddingInline: compactControl.paddingInline,
  },
});

export const compactControls = stylex.createTheme(controls, {
  height: compactControl.height,
  paddingBlock: compactControl.paddingBlock,
  paddingInline: compactControl.paddingInline,
  background: "transparent",
  border: "transparent",
});
