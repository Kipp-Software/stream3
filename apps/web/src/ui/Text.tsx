import * as stylex from "@stylexjs/stylex";
import type { ComponentPropsWithoutRef } from "react";
import { colors, type } from "./tokens.stylex";

type TextProps = Omit<
  ComponentPropsWithoutRef<"span">,
  "className" | "style"
> & {
  as?: "span" | "p" | "small" | "output";
  paragraph?: boolean;
  tone?: "default" | "muted" | "danger" | "warning";
  size?: "body" | "small" | "caption";
  xstyle?: stylex.StyleXStyles;
};
export function Text({
  as: Tag = "span",
  paragraph = Tag === "p",
  tone = "default",
  size = "body",
  xstyle,
  ...props
}: TextProps) {
  const sx = stylex.props(
    styles.base,
    styles[tone],
    sizes[size],
    paragraph && styles.paragraph,
    xstyle,
  );
  return <Tag {...props} {...sx} />;
}
const styles = stylex.create({
  base: { lineHeight: 1.5 },
  paragraph: { marginBlock: 8, display: "block" },
  default: { color: colors["--text"] },
  muted: { color: colors["--muted"] },
  danger: { color: colors["--danger"] },
  warning: { color: colors["--warning"] },
});
const sizes = stylex.create({
  body: { fontSize: type.body },
  small: { fontSize: type.label },
  caption: { fontSize: type.caption },
});
