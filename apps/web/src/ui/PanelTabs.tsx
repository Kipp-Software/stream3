import { Tabs } from "@base-ui/react/tabs";
import * as stylex from "@stylexjs/stylex";
import type { ReactNode } from "react";
import { editorBarStyles } from "./editor-bar.styles";
import { focusStyles } from "./focus.styles";
import { selectionStyles } from "./selection.styles";
import { colors, space, type } from "./tokens.stylex";

type TabSelectorProps<T extends string> = {
  label: string;
  value: T;
  onValueChange: (value: T) => void;
  options: readonly { value: T; label: string; title?: string }[];
  actions?: ReactNode;
  children: ReactNode;
};

/** The inspector mounts only the active editor. Drafts live with its owner. */
export function PanelTabs<T extends string>({
  children,
  panelStyle,
  ...props
}: TabSelectorProps<T> & { panelStyle?: stylex.StyleXStyles }) {
  return (
    <TabSelector
      {...props}
      xstyle={panelTabStyles.root}
      headerStyle={[editorBarStyles.row, panelTabStyles.header]}
      tabStyle={editorBarStyles.control}
    >
      {props.options.map((option) => (
        <TabPanel
          key={option.value}
          value={option.value}
          xstyle={[panelTabStyles.panel, panelStyle]}
        >
          {option.value === props.value ? children : null}
        </TabPanel>
      ))}
    </TabSelector>
  );
}

export function TabSelector<T extends string>({
  label,
  value,
  options,
  onValueChange,
  actions,
  children,
  xstyle,
  headerStyle,
  tabStyle,
}: TabSelectorProps<T> & {
  xstyle?: stylex.StyleXStyles;
  headerStyle?: stylex.StyleXStyles;
  tabStyle?: stylex.StyleXStyles;
}) {
  return (
    <Tabs.Root
      value={value}
      onValueChange={(next) => {
        const option = options.find((option) => option.value === next);
        if (option) onValueChange(option.value);
      }}
      {...stylex.props(panelTabStyles.flat, xstyle)}
    >
      <div {...stylex.props(headerStyle)}>
        <Tabs.List
          aria-label={label}
          {...stylex.props(selectionStyles.list, panelTabStyles.list)}
        >
          {options.map((option) => (
            <Tabs.Tab
              key={option.value}
              value={option.value}
              title={option.title}
              {...stylex.props(
                selectionStyles.option,
                panelTabStyles.tab,
                focusStyles.visible,
                tabStyle,
              )}
            >
              {option.label}
            </Tabs.Tab>
          ))}
          <Tabs.Indicator
            {...stylex.props(
              selectionStyles.indicator,
              panelTabStyles.indicator,
            )}
          />
        </Tabs.List>
        {actions}
      </div>
      {children}
    </Tabs.Root>
  );
}

/** Keep tab relationships and draft editors mounted while Base UI hides them. */
export function TabPanel({
  value,
  children,
  xstyle,
}: {
  value: string;
  children: ReactNode;
  xstyle?: stylex.StyleXStyles;
}) {
  return (
    <Tabs.Panel
      value={value}
      keepMounted
      {...stylex.props(focusStyles.visible, xstyle)}
    >
      {children}
    </Tabs.Panel>
  );
}

const panelTabStyles = stylex.create({
  root: { display: "flex", flexDirection: "column", minHeight: 0, flex: 1 },
  header: {
    display: "flex",
    alignItems: "center",
    flexShrink: 0,
    gap: space.sm,
    paddingInline: space.lg,
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors["--line"],
  },
  flat: { display: "contents" },
  list: { flex: 1 },
  indicator: {
    top: 0,
    left: 0,
    transform: "translate(var(--active-tab-left), var(--active-tab-top))",
    width: "var(--active-tab-width)",
    height: "var(--active-tab-height)",
    transitionProperty: "transform, width, height",
  },
  tab: {
    fontSize: type.label,
    fontFamily: type.family,
    fontWeight: 500,
    borderWidth: 0,
    borderRadius: 4,
    paddingBlock: space.sm,
    paddingInline: space.md,
    backgroundColor: "transparent",
    color: {
      default: colors["--muted"],
      ":is([data-active])": colors["--text"],
      ":hover": colors["--text"],
    },
    cursor: "pointer",
  },
  panel: {
    flex: 1,
    minHeight: 0,
    overflow: "auto",
    scrollbarWidth: "thin",
  },
});
