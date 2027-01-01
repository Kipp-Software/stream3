import * as stylex from "@stylexjs/stylex";
import type { ComponentPropsWithoutRef } from "react";
import { colors, space, type } from "./tokens.stylex";
export function Status({
  as: Tag = "span",
  tone = "muted",
  ...props
}: Omit<ComponentPropsWithoutRef<"span">, "className" | "style"> & {
  as?: "span" | "output";
  tone?: "muted" | "default" | "danger" | "success";
}) {
  return <Tag {...props} {...stylex.props(styles.root, styles[tone])} />;
}
const styles = stylex.create({
  root: {
    display: "inline-flex",
    alignItems: "center",
    gap: space.xs,
    fontSize: type.label,
  },
  muted: { color: colors["--muted"] },
  default: { color: colors["--text"] },
  success: { color: colors["--success"] },
  danger: { color: colors["--danger"] },
});
