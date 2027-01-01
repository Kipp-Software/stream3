import { usePickerHistory, type PickerKind } from "./picker-history";
import { automationChoiceRow } from "../../ui/markers.stylex";
import { useAutomationCatalogStatus } from "../AutomationCatalogContext";
import { PlatformIcon } from "../../ui/PlatformIcon";
import { useRef, useState, type ReactElement, type ReactNode } from "react";
import * as stylex from "@stylexjs/stylex";
import { ChevronDown, ChevronRight, Search, Star, History } from "lucide-react";
import {
  automationRoots,
  automationGroup,
  compareAutomationPlacement,
  type AutomationPlacement,
  type AutomationRoot,
} from "@stream3/contracts";
import {
  Menu,
  type MenuSurfaceTransition,
  MenuTrigger,
  MenuPopup,
  MenuItem,
  MenuCheckboxItem,
  MenuFilter,
  MenuGroup,
  MenuSearch,
  MenuList,
  MenuText,
  Submenu,
  SubmenuTrigger,
} from "../../ui/Menu";
import { Button } from "../../ui/Button";
import { Text } from "../../ui/Text";
import { useControlDisabled } from "../../ui/Fieldset";
import { colors, space } from "../../ui/tokens.stylex";

const menuMaxHeight = 420;
const shortMenuLimit = 6;
const searchHeight = 48;
const headingClearance = 40;

export type AutomationPickerChoice = {
  key: string;
  label: string;
  placement: AutomationPlacement;
  searchText?: string;
};
export function AutomationPicker<T extends AutomationPickerChoice>({
  label,
  kind,
  options,
  value,
  fallback,
  icon,
  optionIcon,
  actionTrigger,
  disabled: ownDisabled,
  onSelect,
}: {
  label: string;
  kind: PickerKind;
  options: readonly T[];
  value?: T;
  fallback: string;
  icon?: ReactNode;
  optionIcon: (choice: T) => ReactNode;
  actionTrigger?: ReactElement;
  disabled?: boolean;
  onSelect: (choice: T) => void;
}) {
  const disabled = useControlDisabled(ownDisabled);
  const selectedLabel = value
    ? `${automationRoots[value.placement.root].label} › ${value.label}`
    : fallback;
  const history = usePickerHistory(kind);
  const { status, retry } = useAutomationCatalogStatus();
  const popup = useRef<HTMLDivElement>(null);
  const submenuSurface = useRef<MenuSurfaceTransition | null>(null);
  const submenuAnchor = useRef<{
    width: number;
    height: number;
    rect: DOMRect;
  } | null>(null);
  const submenuTriggers = useRef(new Map<string, HTMLElement>());
  const [query, setQuery] = useState("");
  const sorted = [...options].sort(compareAutomationPlacement);
  const roots = [...new Set(sorted.map((choice) => choice.placement.root))];
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = sorted.filter((choice) =>
    words.every((word) =>
      `${automationRoots[choice.placement.root].label} ${automationGroup(choice.placement).label} ${choice.label} ${choice.searchText ?? ""}`
        .toLowerCase()
        .includes(word),
    ),
  );
  const row = (entry: T, context = false) => (
    <div
      key={entry.key}
      role="presentation"
      {...stylex.props(automationChoiceRow, styles.choiceRow)}
    >
      <MenuItem
        xstyle={[
          styles.choice,
          history.favorites.includes(entry.key) && styles.favoriteChoice,
        ]}
        onClick={() => {
          history.remember(entry.key);
          onSelect(entry);
        }}
        aria-current={entry.key === value?.key ? "true" : undefined}
        title={`${automationRoots[entry.placement.root].label} › ${entry.label}`}
      >
        {optionIcon(entry)}
        <span {...stylex.props(styles.choiceName)}>
          {context
            ? `${automationRoots[entry.placement.root].label} › ${entry.label}`
            : entry.label}
        </span>
      </MenuItem>
      <MenuCheckboxItem
        xstyle={[
          styles.favorite,
          history.favorites.includes(entry.key) && styles.favoriteVisible,
        ]}
        checked={history.favorites.includes(entry.key)}
        onCheckedChange={() => history.toggle(entry.key)}
        aria-label={`Favorite ${entry.label}`}
        title={
          history.favorites.includes(entry.key)
            ? "Remove favorite"
            : "Add favorite"
        }
      >
        <Star
          size={14}
          aria-hidden="true"
          fill={history.favorites.includes(entry.key) ? "currentColor" : "none"}
        />
      </MenuCheckboxItem>
    </div>
  );
  const items = (entries: readonly T[], root?: AutomationRoot) => {
    const groups: { key: string; label: string; entries: T[] }[] = [];
    for (const entry of entries) {
      const key = `${entry.placement.root}/${entry.placement.group}`;
      let group = groups.at(-1);
      if (group?.key !== key) {
        group = {
          key,
          label: root
            ? automationGroup(entry.placement).label
            : `${automationRoots[entry.placement.root].label} / ${automationGroup(entry.placement).label}`,
          entries: [],
        };
        groups.push(group);
      }
      group.entries.push(entry);
    }
    return groups.map((group) => (
      <MenuGroup
        key={group.key}
        label={group.label}
        labelStyle={[styles.heading, !root && styles.searchHeading]}
      >
        {group.entries.map((entry) => row(entry))}
      </MenuGroup>
    ));
  };
  const sections = [
    {
      key: "favorites",
      label: "Favorites",
      icon: <Star size={14} />,
      entries: sorted.filter((entry) => history.favorites.includes(entry.key)),
    },
    {
      key: "recent",
      label: "Recently used",
      icon: <History size={14} />,
      entries: history.recent.flatMap((key) => {
        const entry = options.find((choice) => choice.key === key);
        return entry ? [entry] : [];
      }),
    },
    ...roots.map((root) => ({
      key: root,
      root,
      label: automationRoots[root].label,
      icon:
        root === "twitch" || root === "youtube" || root === "kick" ? (
          <PlatformIcon platform={root} decorative />
        ) : null,
      entries: sorted.filter((choice) => choice.placement.root === root),
    })),
  ];
  return (
    <MenuFilter query={query} onQueryChange={setQuery}>
      <Menu
        disabled={disabled}
        onOpenChange={(open) => {
          if (open) {
            submenuSurface.current = null;
            submenuAnchor.current = null;
          }
        }}
      >
        {actionTrigger ? (
          <MenuTrigger
            disabled={disabled}
            aria-label={label}
            render={actionTrigger}
          />
        ) : (
          <div {...stylex.props(styles.selection)}>
            <MenuTrigger
              disabled={disabled}
              aria-label={`${selectedLabel}, ${label}`}
              render={<Button xstyle={styles.picker} />}
            >
              {icon}
              <span
                {...stylex.props(styles.selectedText)}
                title={value ? selectedLabel : undefined}
              >
                {selectedLabel}
              </span>
              <ChevronDown size={13} />
            </MenuTrigger>
          </div>
        )}
        <MenuPopup
          label={label}
          align="start"
          width={320}
          popupRef={popup}
          maxHeight={menuMaxHeight}
          xstyle={words.length ? styles.filteredPopup : styles.popup}
        >
          <div {...stylex.props(styles.search)}>
            <Search size={13} aria-hidden="true" />
            <MenuSearch label={`Search ${label.toLowerCase()}`} />
          </div>
          <MenuList label={label}>
            {words.length
              ? items(matches)
              : sections.map((section) => (
                  <Submenu key={section.key}>
                    <SubmenuTrigger
                      delay={0}
                      closeDelay={180}
                      ref={(node) => {
                        if (node)
                          submenuTriggers.current.set(section.key, node);
                        else submenuTriggers.current.delete(section.key);
                      }}
                    >
                      <span
                        {...stylex.props(styles.iconSlot)}
                        aria-hidden="true"
                      >
                        {section.icon}
                      </span>
                      <MenuText>{section.label}</MenuText>
                      <ChevronRight size={13} />
                    </SubmenuTrigger>
                    <MenuPopup
                      label={section.label}
                      anchor={
                        section.entries.length <= shortMenuLimit
                          ? {
                              getBoundingClientRect: () => {
                                const parent =
                                  popup.current?.getBoundingClientRect();
                                const trigger = submenuTriggers.current
                                  .get(section.key)
                                  ?.getBoundingClientRect();
                                return DOMRect.fromRect({
                                  x: parent?.x ?? 0,
                                  y: trigger?.y ?? parent?.y ?? 0,
                                  width: parent?.width ?? 0,
                                  height: trigger?.height ?? 0,
                                });
                              },
                            }
                          : {
                              // Long siblings share a stable origin while their content changes.
                              getBoundingClientRect: () => {
                                const cached = submenuAnchor.current;
                                if (
                                  cached?.width === window.innerWidth &&
                                  cached.height === window.innerHeight
                                )
                                  return cached.rect;
                                const parent =
                                  popup.current?.getBoundingClientRect();
                                const rect = DOMRect.fromRect({
                                  x: parent?.x ?? 0,
                                  y: Math.max(
                                    8,
                                    Math.min(
                                      parent?.y ?? 8,
                                      window.innerHeight - menuMaxHeight - 8,
                                    ),
                                  ),
                                  width: parent?.width ?? 0,
                                  height: 0,
                                });
                                if (parent)
                                  submenuAnchor.current = {
                                    width: window.innerWidth,
                                    height: window.innerHeight,
                                    rect,
                                  };
                                return rect;
                              },
                            }
                      }
                      collisionAvoidance={{
                        side: "flip",
                        align:
                          section.entries.length <= shortMenuLimit
                            ? "shift"
                            : "none",
                        fallbackAxisSide: "none",
                      }}
                      side="right"
                      align="start"
                      width={300}
                      maxHeight={menuMaxHeight}
                      transitionSurface={submenuSurface}
                      xstyle={styles.submenu}
                    >
                      {"root" in section
                        ? items(section.entries, section.root)
                        : section.entries.map((entry) => row(entry, true))}
                      {!section.entries.length && (
                        <Text tone="muted" size="small">
                          {section.key === "favorites"
                            ? "Star a choice to add it here."
                            : "Selected choices appear here."}
                        </Text>
                      )}
                    </MenuPopup>
                  </Submenu>
                ))}
            {status.type === "error" && (
              <MenuItem closeOnClick={false} onClick={retry}>
                Retry connections
              </MenuItem>
            )}
          </MenuList>
          {status.type !== "ready" && (
            <Text
              as="output"
              tone={status.type === "error" ? "warning" : "muted"}
              size="small"
            >
              {status.type === "loading"
                ? "Loading integrations…"
                : status.message}
            </Text>
          )}
          {matches.length === 0 && status.type !== "loading" && (
            <Text as="output" tone="muted" size="small">
              No matching options.
            </Text>
          )}
        </MenuPopup>
      </Menu>
    </MenuFilter>
  );
}
// Filtered results retain focus in the search box while the active item changes.
const activeRow = ":is(:hover, :focus-within, :has(> [data-highlighted]))";
const styles = stylex.create({
  picker: { width: "100%" },
  choiceRow: { position: "relative", minWidth: 0 },
  choice: {
    width: "100%",
    paddingRight: {
      default: 8,
      [stylex.when.ancestor(activeRow, automationChoiceRow)]: 34,
      "@media (hover: none)": 34,
    },
    transitionProperty: "padding-right",
    transitionDuration: {
      default: "180ms",
      "@media (prefers-reduced-motion: reduce)": "0ms",
    },
    transitionTimingFunction: "ease-out",
  },
  favoriteChoice: { paddingRight: 34 },
  favoriteVisible: {
    opacity: 1,
    pointerEvents: "auto",
    transform: "translateX(0)",
  },
  choiceName: {
    flex: 1,
    minWidth: 0,
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  favorite: {
    position: "absolute",
    right: 2,
    top: 0,
    bottom: 0,
    width: 28,
    paddingInline: 0,
    justifyContent: "center",
    opacity: {
      default: 0,
      [stylex.when.ancestor(activeRow, automationChoiceRow)]: 1,
      "@media (hover: none)": 1,
    },
    pointerEvents: {
      default: "none",
      [stylex.when.ancestor(activeRow, automationChoiceRow)]: "auto",
      "@media (hover: none)": "auto",
    },
    transform: {
      default: "translateX(6px)",
      [stylex.when.ancestor(activeRow, automationChoiceRow)]: "translateX(0)",
      "@media (hover: none)": "translateX(0)",
    },
    transitionProperty: "opacity, transform",
    transitionDuration: {
      default: "180ms",
      "@media (prefers-reduced-motion: reduce)": "0ms",
    },
    transitionTimingFunction: "ease-out",
  },
  iconSlot: {
    width: 14,
    flexShrink: 0,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
  },
  selection: { flexGrow: 1, flexBasis: 0, minWidth: 0 },
  selectedText: {
    flexGrow: 1,
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    textAlign: "start",
  },
  heading: {
    position: "sticky",
    top: -5,
    zIndex: 1,
    backgroundColor: colors["--panel"],
  },
  // Allow keyboard navigation to scroll highlighted items past sticky rows.
  popup: { scrollPaddingBlockStart: searchHeight },
  filteredPopup: { scrollPaddingBlockStart: searchHeight + headingClearance },
  submenu: { scrollPaddingBlockStart: headingClearance },
  searchHeading: { top: searchHeight - 5 },
  search: {
    position: "sticky",
    top: -5,
    zIndex: 2,
    height: searchHeight,
    backgroundColor: colors["--panel"],
    display: "flex",
    alignItems: "center",
    gap: space.sm,
    paddingBlock: space.sm,
    paddingInline: space.sm,
  },
});
