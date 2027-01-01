import type { ReactNode } from "react";
import * as stylex from "@stylexjs/stylex";
import { space } from "./tokens.stylex";

/** Content-sized commands, including when composed inside a stretching column. */
export function ActionGroup({
  children,
  compact = false,
  align = "start",
}: {
  children: ReactNode;
  compact?: boolean;
  align?: "start" | "end";
}) {
  return (
    <div
      {...stylex.props(
        styles.root,
        compact && styles.compact,
        align === "end" && styles.end,
      )}
    >
      {children}
    </div>
  );
}
const styles = stylex.create({
  root: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: space.md,
    minWidth: 0,
  },
  compact: { gap: space.sm },
  end: { justifyContent: "flex-end" },
});
