import { Autocomplete } from "@base-ui/react/autocomplete";
import * as stylex from "@stylexjs/stylex";
import { Search } from "lucide-react";
import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { Input } from "./Field";
import { ListItemButton, ListItemContent } from "./ListItemButton";
import { navigationStyles } from "./navigation.styles";
import { colors, space, shape, type } from "./tokens.stylex";

// The caller supplies a filtered page. Keep identity independent of display
// labels, object references and array positions when its data changes.
export function InlineAutocomplete<
  T extends {
    id: string;
    label: string;
    icon?: ReactNode;
    disabled?: boolean;
  },
>({
  input,
  label,
  listLabel,
  placeholder,
  query,
  items,
  onQueryChange,
  onSelect,
  onPage,
  onCopy,
  trailing,
  actions,
}: {
  input: RefObject<HTMLInputElement | null>;
  label: string;
  listLabel: string;
  placeholder: string;
  query: string;
  items: readonly T[];
  onQueryChange: (value: string) => void;
  onSelect: (item: T) => void;
  onPage?: (direction: 1 | -1) => void;
  onCopy?: (item: T) => void;
  trailing?: (item: T) => ReactNode;
  actions?: ReactNode;
}) {
  const list = useRef<HTMLDivElement>(null);
  const highlight = useRef<string | undefined>(undefined);
  const enabled = items.filter((item) => !item.disabled);
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0;
  }, [query]);
  return (
    <Autocomplete.Root<string>
      inline
      open
      keepHighlight
      autoHighlight="always"
      items={enabled.map((item) => item.id)}
      filter={null}
      itemToStringValue={(id) =>
        enabled.find((item) => item.id === id)?.label ?? ""
      }
      value={query}
      onValueChange={(value, details) => {
        if (details.reason !== "input-change") return;
        onQueryChange(value);
      }}
      onItemHighlighted={(id) => {
        highlight.current = id;
      }}
    >
      <div {...stylex.props(styles.header)}>
        <Search size={17} aria-hidden="true" />
        <Autocomplete.Input
          ref={input}
          aria-label={label}
          autoComplete="off"
          spellCheck={false}
          placeholder={placeholder}
          render={<Input size="small" xstyle={styles.input} />}
          onKeyDown={(event) => {
            const key = event.key;
            if (event.nativeEvent.isComposing || key === " ") {
              event.preventBaseUIHandler();
              return;
            }
            if (
              onCopy &&
              key.toLowerCase() === "c" &&
              event.shiftKey &&
              (event.metaKey || event.ctrlKey)
            ) {
              const item = enabled.find((row) => row.id === highlight.current);
              if (item) {
                event.preventDefault();
                event.preventBaseUIHandler();
                onCopy(item);
              }
            } else if (onPage && (key === "PageDown" || key === "PageUp")) {
              event.preventDefault();
              event.preventBaseUIHandler();
              onPage(key === "PageDown" ? 1 : -1);
            }
          }}
        />
        {actions}
      </div>
      <Autocomplete.List
        ref={list}
        aria-label={listLabel}
        {...stylex.props(styles.results)}
      >
        {items.map((item) => {
          const title = <span title={item.label}>{item.label}</span>;
          // Base UI highlights disabled items. Keep unavailable items
          // visible to assistive technology but outside the navigable collection.
          if (item.disabled)
            return (
              <ListItemButton
                key={item.id}
                // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Disabled rich option in an ARIA listbox, outside keyboard navigation.
                role="option"
                aria-selected={false}
                disabled
                leading={item.icon}
                title={title}
                trailing="Unavailable"
              />
            );
          return (
            <Autocomplete.Item
              key={item.id}
              value={item.id}
              onClick={() => onSelect(item)}
              {...stylex.props(navigationStyles.row, styles.result)}
            >
              <ListItemContent
                title={title}
                leading={item.icon}
                trailing={trailing?.(item)}
              />
            </Autocomplete.Item>
          );
        })}
      </Autocomplete.List>
    </Autocomplete.Root>
  );
}
const styles = stylex.create({
  header: {
    display: "flex",
    alignItems: "center",
    paddingBlock: space.sm,
    paddingInlineStart: space.xl,
    paddingInlineEnd: space.md,
    gap: space.md,
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors["--line"],
    color: { default: colors["--muted"], ":focus-within": colors["--focus"] },
    fontSize: type.title,
  },
  input: {
    flex: 1,
    paddingInline: space.xs,
    paddingBlock: space.xs,
    borderWidth: 0,
    backgroundColor: "transparent",
    caretColor: colors["--focus"],
  },
  result: {
    display: "inline-flex",
    alignItems: "center",
    width: "100%",
    lineHeight: "18px",
    cursor: "pointer",
    borderRadius: shape.control,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: "transparent",
    backgroundColor: {
      default: "transparent",
      ":is([data-highlighted])": colors["--raised"],
    },
  },
  results: {
    overflowY: "auto",
    minHeight: 0,
    paddingBlock: space.xs,
    paddingInline: space.sm,
  },
});
