import * as stylex from "@stylexjs/stylex";
import type { ReactNode } from "react";
import { colors, space, type } from "./tokens.stylex";

export function DocumentPage({
  title,
  description,
  children,
  compact = false,
  width = "document",
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
  compact?: boolean;
  width?: "document" | "wide";
}) {
  return (
    <div {...stylex.props(styles.page, compact && styles.compactPage)}>
      <div {...stylex.props(styles.document, width === "wide" && styles.wide)}>
        <header
          {...stylex.props(
            styles.pageHeading,
            compact && styles.compactHeading,
          )}
        >
          <h1 {...stylex.props(styles.pageTitle)}>{title}</h1>
          {description && (
            <p {...stylex.props(styles.description)}>{description}</p>
          )}
        </header>
        {children}
      </div>
    </div>
  );
}

export function DocumentSection({
  title,
  description,
  icon,
  status,
  children,
  compact = false,
}: {
  title: string;
  description?: ReactNode;
  icon?: ReactNode;
  status?: ReactNode;
  children?: ReactNode;
  compact?: boolean;
}) {
  return (
    <section
      aria-label={title}
      {...stylex.props(styles.section, compact && styles.compactSection)}
    >
      <div {...stylex.props(styles.heading, !children && styles.headingOnly)}>
        {icon && <span {...stylex.props(styles.icon)}>{icon}</span>}
        <div {...stylex.props(styles.headingText)}>
          <h2 {...stylex.props(styles.sectionTitle)}>{title}</h2>
          {description && (
            <p {...stylex.props(styles.description)}>{description}</p>
          )}
        </div>
        {status}
      </div>
      {children && <div {...stylex.props(styles.content)}>{children}</div>}
    </section>
  );
}
const styles = stylex.create({
  page: {
    flex: 1,
    minHeight: 0,
    overflow: "auto",
    paddingBlock: "24px 32px",
    paddingInline: { default: 30, "@media (max-width: 650px)": space.xl },
  },
  compactPage: { paddingBlock: "16px 24px" },
  compactHeading: { marginBottom: space.lg },
  compactSection: { paddingBlock: space.lg },
  document: { maxWidth: 900, marginInline: "auto" },
  wide: { maxWidth: 1280 },
  pageHeading: { marginBottom: space.section },
  pageTitle: {
    fontSize: 20,
    fontWeight: 500,
    letterSpacing: -0.4,
    marginBlock: "0 6px",
    marginInline: 0,
  },
  description: {
    color: colors["--muted"],
    fontSize: type.label,
    lineHeight: 1.5,
    marginBlock: "4px 0",
    marginInline: 0,
  },
  section: {
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors["--line"],
    paddingBlock: space.section,
  },
  heading: {
    display: "flex",
    alignItems: "flex-start",
    gap: space.md,
    marginBottom: space.lg,
  },
  headingOnly: { marginBottom: 0 },
  icon: {
    color: colors["--muted"],
    display: "flex",
    alignItems: "center",
    minHeight: 24,
    flexShrink: 0,
  },
  headingText: { flex: 1, minWidth: 0 },
  sectionTitle: {
    fontSize: type.body,
    fontWeight: 500,
    marginBlock: 0,
    marginInline: 0,
  },
  content: {
    display: "flex",
    flexDirection: "column",
    gap: space.md,
    fontSize: type.label,
    lineHeight: 1.5,
  },
});
