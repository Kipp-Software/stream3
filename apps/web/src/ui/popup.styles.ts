import * as stylex from "@stylexjs/stylex";
import { colors, shape } from "./tokens.stylex";
// Shared floating surface; each adapter owns its sizing, scrolling, and focus.
export const popupStyles = stylex.create({
  surface: {
    maxWidth: "calc(100vw - 16px)",
    backgroundColor: colors["--panel"],
    color: colors["--text"],
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors["--line"],
    borderRadius: shape.popup,
    boxShadow: "0 8px 28px #0003",
    outline: "none",
  },
});
