import * as stylex from "@stylexjs/stylex";
import { space, type } from "./tokens.stylex";

export const editorBarStyles = stylex.create({
  row: {
    height: 49,
    minHeight: 49,
    flexShrink: 0,
    display: "flex",
    alignItems: "center",
    gap: space.sm,
  },
  control: {
    height: 28,
    flexShrink: 0,
    paddingBlock: 0,
    paddingInline: space.md,
    fontSize: type.label,
  },
});
