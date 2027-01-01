import { popupStyles } from "./popup.styles";
import { Combobox } from "@base-ui/react/combobox";
import * as stylex from "@stylexjs/stylex";
import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { Input } from "./Field";
import { useControlDisabled } from "./Fieldset";
import { colors, shape, space, type } from "./tokens.stylex";

// The caller owns remote search and selection acknowledgement. Selecting an
// item never closes the popup or replaces the query before that acknowledgement.
export function SearchSelect<T extends { id: string; name: string }>({
  label,
  value,
  query,
  open,
  items,
  onOpenChange,
  onQueryChange,
  onSelect,
  disabled: ownDisabled,
  readOnly,
  busy,
  onRetry,
  children,
}: {
  label: string;
  value: string;
  query: string;
  open: boolean;
  items: readonly T[];
  onOpenChange: (open: boolean) => void;
  onQueryChange: (query: string) => void;
  onSelect: (item: T) => void;
  disabled?: boolean;
  readOnly?: boolean;
  busy?: boolean;
  onRetry?: () => void;
  children?: ReactNode;
}) {
  const disabled = useControlDisabled(ownDisabled);
  return (
    <Combobox.Root<T>
      items={items}
      value={null}
      inputValue={open ? query : value}
      itemToStringLabel={(item) => item.name}
      itemToStringValue={(item) => item.id}
      filter={null}
      open={open}
      disabled={disabled}
      readOnly={readOnly}
      autoHighlight
      onOpenChange={(next, details) => {
        if (details.reason === "item-press") details.cancel();
        else onOpenChange(next);
      }}
      onInputValueChange={(next, details) => {
        if (details.reason === "input-change") onQueryChange(next);
      }}
      onValueChange={(next, details) => {
        details.cancel();
        if (next && !readOnly) onSelect(next);
      }}
    >
      <div {...stylex.props(styles.inputWrap)}>
        <Combobox.Input
          aria-label={label}
          title={value || "Select an option"}
          placeholder={open ? "Search…" : "Select an option"}
          maxLength={100}
          onFocus={() => {
            if (!disabled && !open) onOpenChange(true);
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            if (event.nativeEvent.isComposing) {
              event.preventBaseUIHandler();
              return;
            }
            if (onRetry && !readOnly && !busy) {
              // Browser defaults and the combobox's close behavior are independent.
              event.preventBaseUIHandler();
              event.preventDefault();
              onRetry();
            }
          }}
          render={<Input xstyle={styles.input} />}
        />
        <ChevronDown
          size={12}
          aria-hidden="true"
          {...stylex.props(styles.icon)}
        />
      </div>
      <Combobox.Portal>
        <Combobox.Positioner
          sideOffset={4}
          collisionPadding={12}
          {...stylex.props(styles.positioner)}
        >
          <Combobox.Popup {...stylex.props(popupStyles.surface, styles.popup)}>
            <Combobox.List aria-label={`${label} options`} aria-busy={busy}>
              {(item: T) => (
                <Combobox.Item
                  key={item.id}
                  value={item}
                  disabled={readOnly}
                  {...stylex.props(styles.item)}
                >
                  {item.name}
                </Combobox.Item>
              )}
            </Combobox.List>
            <Combobox.Empty>{children}</Combobox.Empty>
            {items.length > 0 && children}
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}
const styles = stylex.create({
  inputWrap: { position: "relative", minWidth: 0 },
  input: { paddingRight: 24 },
  icon: {
    position: "absolute",
    right: 6,
    top: "50%",
    transform: "translateY(-50%)",
    color: colors["--muted"],
    pointerEvents: "none",
  },
  positioner: { zIndex: 1100, outline: "none" },
  popup: {
    width: "max(260px, var(--anchor-width))",
    maxHeight: "min(260px, var(--available-height))",
    overflowY: "auto",
    paddingBlock: space.xs,
    paddingInline: space.xs,
    outline: "none",
  },
  item: {
    paddingBlock: space.sm,
    paddingInline: space.md,
    borderRadius: shape.control,
    fontSize: type.label,
    overflowWrap: "anywhere",
    cursor: "default",
    outline: "none",
    backgroundColor: {
      default: "transparent",
      ":is([data-highlighted])": colors["--hover"],
    },
    opacity: { default: 1, ":is([data-disabled])": 0.38 },
  },
});
