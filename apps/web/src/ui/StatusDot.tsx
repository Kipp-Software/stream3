import * as stylex from "@stylexjs/stylex";
import { colors } from "./tokens.stylex";

/** Decorative companion to a visible status label; never conveys state alone. */
export function StatusDot({
  tone = "muted",
}: {
  tone?: "muted" | "ready" | "warning" | "danger";
}) {
  return (
    <span aria-hidden="true" {...stylex.props(styles.dot, styles[tone])} />
  );
}
const styles = stylex.create({
  dot: {
    display: "inline-block",
    width: 6,
    height: 6,
    borderRadius: "50%",
    flexShrink: 0,
  },
  muted: { backgroundColor: colors["--muted"] },
  ready: { backgroundColor: colors["--accent"] },
  warning: { backgroundColor: colors["--warning"] },
  danger: { backgroundColor: colors["--danger"] },
});
