import { useContext, useState, type ReactNode } from "react";
import { SectionActionsTarget } from "./SectionActions";
import * as stylex from "@stylexjs/stylex";
import { colors, space, type } from "./tokens.stylex";

/** A visible document group. Omit title when the enclosing surface names it. */
export function ContentSection({
  title,
  hint,
  children,
  actions,
}: {
  title?: ReactNode;
  hint?: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  const inheritedTarget = useContext(SectionActionsTarget);
  const [target, setTarget] = useState<HTMLDivElement | null>(null);
  return (
    <SectionActionsTarget value={title ? target : inheritedTarget}>
      <section {...stylex.props(styles.root, !title && styles.body)}>
        {(title || hint || actions) && (
          <header {...stylex.props(styles.header)}>
            <h3 {...stylex.props(styles.title)}>{title}</h3>
            {hint && <span {...stylex.props(styles.hint)}>{hint}</span>}
            <div ref={setTarget} {...stylex.props(styles.actions)}>
              {actions}
            </div>
          </header>
        )}
        {children}
      </section>
    </SectionActionsTarget>
  );
}
const styles = stylex.create({
  root: {
    display: "flex",
    flexDirection: "column",
    gap: space.lg,
    minWidth: 0,
    paddingBlock: space.lg,
  },
  body: { paddingBlock: 0 },
  header: {
    display: "flex",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: space.lg,
  },
  title: {
    marginBlock: 0,
    marginInline: 0,
    fontSize: type.title,
    fontWeight: 600,
    overflowWrap: "anywhere",
    flex: 1,
  },
  actions: { display: "flex", alignItems: "center", gap: space.sm },
  hint: { fontSize: type.body, color: colors["--muted"] },
});
