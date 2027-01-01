import * as stylex from "@stylexjs/stylex";
import type { ComponentProps, ReactNode } from "react";
import { workspaceStyles } from "./workspace.styles";
import { Button } from "./Button";
import { colors, type } from "./tokens.stylex";
import { navigationStyles } from "./navigation.styles";
export function NavigationButton({
  selected = false,
  collapsed = false,
  icon,
  reserveIconSpace = false,
  label,
  detail,
  xstyle,
  ...props
}: Omit<ComponentProps<typeof Button>, "children"> & {
  selected?: boolean;
  collapsed?: boolean;
  icon?: ReactNode;
  reserveIconSpace?: boolean;
  label: string;
  detail?: ReactNode;
}) {
  return (
    <Button
      {...props}
      variant="quiet"
      aria-current={selected ? "page" : undefined}
      title={props.title ?? label}
      xstyle={[
        styles.root,
        navigationStyles.row,
        selected && styles.selected,
        xstyle,
      ]}
    >
      {(icon || reserveIconSpace) && (
        <span aria-hidden="true" {...stylex.props(navigationStyles.icon)}>
          {icon}
        </span>
      )}
      <span
        {...stylex.props(
          styles.label,
          workspaceStyles.sidebarText,
          collapsed && workspaceStyles.sidebarTextCollapsed,
        )}
      >
        {label}
      </span>
      {detail && (
        <span
          {...stylex.props(
            styles.detail,
            workspaceStyles.sidebarText,
            collapsed && workspaceStyles.sidebarTextCollapsed,
          )}
        >
          {detail}
        </span>
      )}
    </Button>
  );
}
const styles = stylex.create({
  root: {
    width: "100%",
    minWidth: 0,
    overflow: "hidden",
    flexShrink: 0,
    justifyContent: "flex-start",
    fontSize: type.body,
    textAlign: "left",
  },
  selected: {
    backgroundColor: colors["--raised"],
    color: colors["--text"],
    fontWeight: 600,
  },
  label: {
    flex: 1,
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  detail: { flexShrink: 0, fontSize: type.caption, color: colors["--muted"] },
});
