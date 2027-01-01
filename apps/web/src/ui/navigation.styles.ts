import * as stylex from "@stylexjs/stylex";
import { space } from "./tokens.stylex";

// Shared by workspace navigation and resource navigation lists.
export const navigationStyles = stylex.create({
  row: {
    minHeight: 36,
    marginBlock: `calc(${space.xs} / 2)`,
    paddingBlock: space.md,
    paddingInline: space.md,
    gap: space.md,
  },
  icon: {
    display: "flex",
    flexShrink: 0,
    width: 22,
    height: 18,
    alignItems: "center",
    justifyContent: "center",
  },
});
