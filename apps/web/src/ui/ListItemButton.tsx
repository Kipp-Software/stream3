import * as stylex from "@stylexjs/stylex";
import type { ComponentProps, ReactNode } from "react";
import { Button } from "./Button";
import { colors, type } from "./tokens.stylex";
import { navigationStyles } from "./navigation.styles";
type ListItemContentProps = {
  leading?: ReactNode;
  reserveIconSpace?: boolean;
  title: ReactNode;
  description?: ReactNode;
  trailing?: ReactNode;
};
export function ListItemButton({
  leading,
  reserveIconSpace,
  title,
  description,
  trailing,
  selected = false,
  xstyle,
  ...props
}: Omit<ComponentProps<typeof Button>, "title" | "children"> &
  ListItemContentProps & {
    selected?: boolean;
  }) {
  return (
    <Button
      {...props}
      variant="quiet"
      xstyle={[
        styles.root,
        navigationStyles.row,
        selected && styles.selected,
        xstyle,
      ]}
    >
      <ListItemContent
        {...{ leading, reserveIconSpace, title, description, trailing }}
      />
    </Button>
  );
}

export function ListItemContent({
  leading,
  reserveIconSpace,
  title,
  description,
  trailing,
}: ListItemContentProps) {
  return (
    <>
      {(leading || reserveIconSpace) && (
        <span {...stylex.props(navigationStyles.icon, styles.leading)}>
          {leading}
        </span>
      )}
      <span {...stylex.props(styles.content)}>
        <span {...stylex.props(styles.title)}>{title}</span>
        {description && (
          <span {...stylex.props(styles.description)}>{description}</span>
        )}
      </span>
      {trailing && <span {...stylex.props(styles.trailing)}>{trailing}</span>}
    </>
  );
}
const styles = stylex.create({
  root: {
    width: "100%",
    justifyContent: "flex-start",
    textAlign: "left",
    color: colors["--text"],
    backgroundColor: {
      default: "transparent",
      ":hover:not(:disabled, [data-selected])": colors["--hover"],
      ":is([data-selected])": colors["--raised"],
    },
  },
  selected: { backgroundColor: colors["--raised"] },
  leading: { color: colors["--muted"] },
  content: { flex: 1, minWidth: 0 },
  title: {
    display: "block",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    fontSize: type.body,
    fontWeight: 500,
    lineHeight: 1.5,
  },
  description: {
    display: "block",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    fontSize: type.caption,
    color: colors["--muted"],
    lineHeight: 1.5,
    marginTop: 1,
  },
  trailing: {
    flexShrink: 0,
    color: colors["--muted"],
    fontSize: type.caption,
    fontVariantNumeric: "tabular-nums",
  },
});
