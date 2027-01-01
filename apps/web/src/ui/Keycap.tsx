import * as stylex from "@stylexjs/stylex";
import type { ReactNode } from "react";
import { colors } from "./tokens.stylex";
export function Keycap({ children }: { children: ReactNode }) {
  return <kbd {...stylex.props(styles.key)}>{children}</kbd>;
}
const styles = stylex.create({
  key: {
    display: "inline-block",
    paddingBlock: 1,
    paddingInline: 4,
    borderWidth: 1,
    borderBottomWidth: 2,
    borderStyle: "solid",
    borderColor: colors["--line"],
    borderRadius: 3,
    backgroundColor: colors["--raised"],
    color: colors["--text"],
    font: "inherit",
    lineHeight: 1.4,
  },
});
