import * as stylex from "@stylexjs/stylex";
import type { ReactNode } from "react";
import { Text } from "./Text";
import { colors, space, type } from "./tokens.stylex";
export function EmptyState({
  icon,
  title,
  children,
  action,
  fill = false,
}: {
  icon?: ReactNode;
  title?: ReactNode;
  children: ReactNode;
  action?: ReactNode;
  fill?: boolean;
}) {
  return (
    <div {...stylex.props(styles.root, fill && styles.fill)}>
      {icon && (
        <span aria-hidden="true" {...stylex.props(styles.icon)}>
          {icon}
        </span>
      )}
      {title && <strong {...stylex.props(styles.title)}>{title}</strong>}
      <Text as="p" size="small" tone="muted" xstyle={styles.description}>
        {children}
      </Text>
      {action && <div {...stylex.props(styles.action)}>{action}</div>}
    </div>
  );
}
const styles = stylex.create({
  root: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    textAlign: "center",
    gap: space.md,
    paddingBlock: 24,
    paddingInline: space.lg,
    color: colors["--muted"],
  },
  action: {
    display: "flex",
    justifyContent: "center",
    alignItems: "center",
    flexWrap: "wrap",
    gap: space.md,
  },
  fill: { flex: 1, minHeight: 160, height: "100%" },
  icon: { display: "flex" },
  title: { fontSize: type.body, fontWeight: 500, color: colors["--text"] },
  description: { maxWidth: 220, marginBlock: 0, marginInline: 0 },
});
