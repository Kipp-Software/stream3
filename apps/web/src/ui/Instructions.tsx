import * as stylex from "@stylexjs/stylex";
import type { ReactNode } from "react";
import { colors, space, shape, type } from "./tokens.stylex";
export function Note({ children }: { children: ReactNode }) {
  return <div {...stylex.props(styles.note)}>{children}</div>;
}
export function Steps({ children }: { children: ReactNode }) {
  return <ol {...stylex.props(styles.steps)}>{children}</ol>;
}
export function Step({ children }: { children: ReactNode }) {
  return <li {...stylex.props(styles.step)}>{children}</li>;
}
const styles = stylex.create({
  note: {
    paddingBlock: space.lg,
    paddingInline: space.lg,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors["--line"],
    borderRadius: shape.control,
    backgroundColor: colors["--raised"],
    fontSize: type.body,
    lineHeight: 1.5,
  },
  steps: {
    listStyleType: "decimal",
    marginBlock: 0,
    marginInline: 0,
    paddingLeft: space.section,
    fontSize: type.body,
    lineHeight: 1.5,
  },
  step: { paddingLeft: space.xs, marginBlock: space.md },
});
