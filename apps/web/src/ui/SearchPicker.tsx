import { popupStyles } from "./popup.styles";
import { Combobox } from "@base-ui/react/combobox";
import * as stylex from "@stylexjs/stylex";
import { ChevronDown, Search, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Select } from "./Select";
import { Button, IconButton } from "./Button";
import { Input } from "./Field";
import { Text } from "./Text";
import { useControlDisabled } from "./Fieldset";
import { colors, shape, space, type } from "./tokens.stylex";

export type PickerOption = {
  key: string;
  label: string;
  detail?: string;
  description?: string;
  help?: string;
  searchText?: string;
  category?: string;
};
export function SearchPicker<T extends PickerOption>({
  label,
  searchLabel,
  value,
  fallback,
  detail,
  options,
  disabled: ownDisabled,
  onSelect,
  inlineSearch = false,
  actionTrigger,
  itemLabel = "option",
}: {
  inlineSearch?: boolean;
  itemLabel?: string;
  actionTrigger?: React.ReactElement;
  label: string;
  searchLabel: string;
  value?: T;
  fallback: ReactNode;
  detail?: string;
  options: readonly T[];
  disabled?: boolean;
  onSelect: (item: T) => void;
}) {
  const disabled = useControlDisabled(ownDisabled);
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState("");
  const categories = [
    ...new Set(
      options.flatMap((item) => (item.category ? [item.category] : [])),
    ),
  ];
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (inlineSearch && open) input.current?.focus();
  }, [inlineSearch, open]);
  if (disabled && open) setOpen(false);
  const { contains } = Combobox.useFilter({ ignorePunctuation: false });
  const words = query.trim().split(/\s+/);
  const matches =
    !category && !query
      ? options
      : options.filter((item) => {
          if (category && item.category !== category) return false;
          const text = `${item.label} ${item.searchText ?? ""}`;
          return words.every((word) => contains(text, word));
        });
  return (
    <Combobox.Root<T>
      items={matches}
      value={value ?? null}
      inputValue={query}
      filter={null}
      autoHighlight
      disabled={disabled}
      open={open}
      itemToStringLabel={(item) => item.label}
      itemToStringValue={(item) => item.key}
      isItemEqualToValue={(a, b) => a.key === b.key}
      onOpenChange={(next, details) => {
        if (
          inlineSearch &&
          !next &&
          (details.reason === "escape-key" || details.reason === "item-press")
        )
          trigger.current?.focus();
        setOpen(next);
        if (next) {
          setQuery("");
          setCategory("");
        }
      }}
      onInputValueChange={(next, details) => {
        if (details.reason === "input-change") setQuery(next);
      }}
      onValueChange={(next) => {
        if (next) onSelect(next);
      }}
    >
      {actionTrigger ? (
        <Combobox.Trigger aria-label={label} render={actionTrigger} />
      ) : inlineSearch ? (
        <div {...stylex.props(styles.inline, open && styles.inlineOpen)}>
          <Combobox.Trigger
            ref={trigger}
            aria-label={label}
            title={label}
            render={<Button variant="quiet" size="icon" />}
          >
            <Search size={14} />
          </Combobox.Trigger>
          {open && (
            <>
              <Combobox.Input
                ref={input}
                aria-label={searchLabel}
                placeholder="Search…"
                render={<Input size="small" xstyle={styles.inlineInput} />}
              />
              <IconButton
                variant="quiet"
                label={`Close ${searchLabel.toLowerCase()}`}
                title="Close search"
                onClick={() => {
                  setOpen(false);
                  trigger.current?.focus();
                }}
              >
                <X size={12} />
              </IconButton>
            </>
          )}
        </div>
      ) : (
        <Combobox.Trigger
          aria-label={label}
          render={<Button xstyle={styles.trigger} />}
        >
          <span {...stylex.props(styles.title)}>
            {value?.label ?? fallback}
            {detail && (
              <Text size="caption" tone="muted" xstyle={styles.detail}>
                {detail}
              </Text>
            )}
          </span>
          <ChevronDown size={13} aria-hidden="true" />
        </Combobox.Trigger>
      )}
      <Combobox.Portal>
        <Combobox.Positioner
          sideOffset={4}
          collisionPadding={8}
          {...stylex.props(styles.positioner)}
        >
          <Combobox.Popup
            aria-label={inlineSearch ? undefined : label}
            initialFocus={inlineSearch ? false : input}
            {...stylex.props(popupStyles.surface, styles.popup)}
          >
            {!inlineSearch && (
              <div {...stylex.props(styles.search)}>
                <Search size={13} aria-hidden="true" />
                <Combobox.Input
                  ref={input}
                  aria-label={searchLabel}
                  placeholder="Search…"
                  render={<Input xstyle={styles.input} />}
                />
              </div>
            )}
            {categories.length > 0 && (
              <div {...stylex.props(styles.search)}>
                <Select
                  positionerStyle={styles.nestedSelect}
                  aria-label="Category"
                  value={category}
                  options={[
                    { value: "", label: "All categories" },
                    ...categories.map((value) => ({ value, label: value })),
                  ]}
                  onValueChange={setCategory}
                />
                <Combobox.Status {...stylex.props(styles.count)}>
                  {matches.length} {itemLabel}
                  {matches.length === 1 ? "" : "s"}
                </Combobox.Status>
              </div>
            )}
            <Combobox.List aria-label={label} {...stylex.props(styles.list)}>
              {(item: T) => (
                <Combobox.Item
                  key={item.key}
                  value={item}
                  {...stylex.props(styles.item)}
                >
                  <span {...stylex.props(styles.itemTitle)}>
                    {item.label}
                    <Text tone="muted" size="caption">
                      {item.detail}
                    </Text>
                  </span>
                  {item.description && (
                    <Text
                      as="p"
                      size="caption"
                      tone="muted"
                      xstyle={styles.description}
                    >
                      {item.description}
                    </Text>
                  )}
                  {item.help && (
                    <Text
                      as="p"
                      size="caption"
                      tone="muted"
                      xstyle={styles.description}
                    >
                      {item.help}
                    </Text>
                  )}
                </Combobox.Item>
              )}
            </Combobox.List>
            <Combobox.Empty
              render={
                <Text as="p" size="small" tone="muted" xstyle={styles.empty} />
              }
            >
              No matching options.
            </Combobox.Empty>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}
const styles = stylex.create({
  inline: {
    display: "flex",
    alignItems: "center",
    width: 28,
    minWidth: 28,
    transition: "width 160ms ease",
    "@media (prefers-reduced-motion: reduce)": { transition: "none" },
  },
  inlineOpen: { width: 200 },
  inlineInput: {
    minWidth: 0,
    width: "100%",
    borderWidth: 0,
    backgroundColor: "transparent",
    paddingInline: 4,
  },

  trigger: {
    width: "100%",
    justifyContent: "space-between",
    textAlign: "left",
    paddingInline: space.md,
    backgroundColor: colors["--input"],
    fontSize: type.label,
  },
  title: { minWidth: 0, display: "flex", flexDirection: "column", gap: 2 },
  detail: { display: "block" },
  positioner: { zIndex: 1100, outline: "none" },
  nestedSelect: { zIndex: 1101 },
  popup: {
    display: "flex",
    flexDirection: "column",
    width: "max(290px, var(--anchor-width))",
    maxHeight: "min(360px, var(--available-height))",
    maxWidth: "calc(100vw - 16px)",
    overflow: "hidden",
    outline: "none",
  },
  search: {
    display: "flex",
    alignItems: "center",
    gap: space.sm,
    paddingBlock: space.sm,
    paddingInline: space.sm,
    color: colors["--muted"],
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors["--line"],
  },
  count: { whiteSpace: "nowrap", flexShrink: 0, fontSize: type.caption },
  input: {
    borderWidth: 0,
    backgroundColor: "transparent",
    paddingBlock: space.sm,
    paddingInline: space.xs,
  },
  list: {
    overflowY: "auto",
    minHeight: 0,
    paddingBlock: space.xs,
    paddingInline: space.xs,
  },
  item: {
    paddingBlock: space.md,
    paddingInline: space.md,
    borderRadius: shape.control,
    fontSize: type.label,
    cursor: "default",
    outline: "none",
    backgroundColor: {
      default: "transparent",
      ":is([data-highlighted])": colors["--hover"],
    },
  },
  itemTitle: {
    display: "flex",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: space.md,
  },
  description: { marginTop: 3, marginBottom: 0 },
  empty: {
    marginBlock: { default: space.lg, ":empty": 0 },
    marginInline: space.lg,
  },
});
