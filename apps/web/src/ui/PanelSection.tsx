import * as stylex from "@stylexjs/stylex";
import type { ReactNode } from "react";
import { colors, space, type } from "./tokens.stylex";
export function PanelSection({
  title,
  children,
}: {
  title?: string;
  children: ReactNode;
}) {
  return (
    <section {...stylex.props(styles.section)}>
      {title && <h4 {...stylex.props(styles.title)}>{title}</h4>}
      {children}
    </section>
  );
}
const styles = stylex.create({
  section: {
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors["--line"],
    paddingTop: space.lg,
    marginTop: space.lg,
  },
  title: {
    marginBlock: 0,
    marginInline: 0,
    color: colors["--muted"],
    fontSize: type.label,
    fontWeight: 500,
  },
});
