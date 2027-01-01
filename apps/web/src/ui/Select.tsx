import { focusStyles } from "./focus.styles";
import { singleLine } from "./density";
import { popupStyles } from "./popup.styles";
import { useControlDisabled } from "./Fieldset";
import { fieldStyles } from "./Field";
import { Button } from "./Button";
import { Select as BaseSelect } from "@base-ui/react/select";
import * as stylex from "@stylexjs/stylex";
import { Check, ChevronDown, X } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { colors, controls, shape, space, type } from "./tokens.stylex";

export type SelectOption = {
  value: string | number;
  label: ReactNode;
  icon?: ReactNode;
  disabled?: boolean;
};
type SelectProps = Pick<
  ComponentProps<"button">,
  | "ref"
  | "id"
  | "disabled"
  | "aria-label"
  | "aria-labelledby"
  | "title"
  | "onBlur"
> & {
  xstyle?: stylex.StyleXStyles;
  positionerStyle?: stylex.StyleXStyles;
  value?: string | number;
  defaultValue?: string | number;
  name?: string;
  required?: boolean;
  options: readonly SelectOption[];
  iconOnly?: boolean;
  filterLabel?: string;
  size?: "default" | "small";
  onValueChange?: (value: string) => void;
  onOpenChange?: (open: boolean) => void;
  onOpenChangeComplete?: (open: boolean) => void;
};
export function Select({
  options,
  iconOnly = false,
  filterLabel,
  size = "default",
  xstyle,
  positionerStyle,
  value,
  defaultValue,
  onValueChange,
  onOpenChange,
  onOpenChangeComplete,
  name,
  required,
  disabled: ownDisabled,
  ...props
}: SelectProps) {
  const disabled = useControlDisabled(ownDisabled);
  const filterable = !!filterLabel;
  const items = options.map((option) => ({
    ...option,
    value: String(option.value),
  }));
  const sx = stylex.props(
    styles.trigger,
    focusStyles.visible,
    singleLine.default,
    size === "small" && singleLine.small,
    xstyle,
  );
  const select = (
    <BaseSelect.Root
      items={items}
      name={name}
      required={required}
      disabled={disabled}
      onOpenChange={onOpenChange}
      onOpenChangeComplete={onOpenChangeComplete}
      value={value === undefined ? undefined : String(value)}
      defaultValue={
        defaultValue === undefined ? undefined : String(defaultValue)
      }
      onValueChange={(next) => {
        if (next !== null) onValueChange?.(next);
      }}
    >
      <BaseSelect.Trigger {...props} {...sx}>
        <BaseSelect.Value {...stylex.props(styles.value, styles.selectedValue)}>
          {(selected: string | null) => {
            const item = items.find((option) => option.value === selected);
            return (
              <>
                {item?.icon && (
                  <span aria-hidden="true" {...stylex.props(styles.optionIcon)}>
                    {item.icon}
                  </span>
                )}
                <span
                  {...stylex.props(
                    styles.value,
                    iconOnly && styles.hiddenLabel,
                  )}
                >
                  {item?.label ?? selected}
                </span>
              </>
            );
          }}
        </BaseSelect.Value>
        <BaseSelect.Icon
          {...stylex.props(styles.icon, iconOnly && styles.hidden)}
        >
          <ChevronDown size={12} />
        </BaseSelect.Icon>
      </BaseSelect.Trigger>
      <BaseSelect.Portal>
        <BaseSelect.Positioner
          sideOffset={4}
          collisionPadding={8}
          {...stylex.props(styles.positioner, positionerStyle)}
        >
          <BaseSelect.Popup
            {...stylex.props(
              popupStyles.surface,
              styles.popup,
              filterable && styles.filterPopup,
            )}
          >
            {filterable && (
              <>
                <div {...stylex.props(styles.filter)}>
                  <BaseSelect.Input
                    aria-label={filterLabel}
                    placeholder={`${filterLabel}…`}
                    {...stylex.props(
                      fieldStyles.input,
                      singleLine.default,
                      singleLine.small,
                      focusStyles.visible,
                    )}
                  />
                  <BaseSelect.Clear
                    aria-label="Clear filter"
                    title="Clear filter"
                    render={<Button variant="quiet" size="icon" />}
                  >
                    <X size={13} />
                  </BaseSelect.Clear>
                </div>
                <BaseSelect.Empty {...stylex.props(styles.empty)}>
                  No matching options.
                </BaseSelect.Empty>
              </>
            )}
            <BaseSelect.List {...stylex.props(filterable && styles.filterList)}>
              {items.map((item) => (
                <BaseSelect.Item
                  key={item.value}
                  value={item.value}
                  disabled={item.disabled}
                  {...stylex.props(styles.item)}
                >
                  {item.icon && (
                    <span
                      aria-hidden="true"
                      {...stylex.props(styles.optionIcon)}
                    >
                      {item.icon}
                    </span>
                  )}
                  <BaseSelect.ItemText
                    {...stylex.props(
                      styles.value,
                      filterable && styles.filterValue,
                    )}
                  >
                    {item.label}
                  </BaseSelect.ItemText>
                  <BaseSelect.ItemIndicator>
                    <Check size={12} />
                  </BaseSelect.ItemIndicator>
                </BaseSelect.Item>
              ))}
            </BaseSelect.List>
          </BaseSelect.Popup>
        </BaseSelect.Positioner>
      </BaseSelect.Portal>
    </BaseSelect.Root>
  );
  return filterable ? (
    <BaseSelect.FilterProvider autoHighlight>
      {select}
    </BaseSelect.FilterProvider>
  ) : (
    select
  );
}
const styles = stylex.create({
  selectedValue: { display: "flex", alignItems: "center", gap: 8 },
  optionIcon: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: 22,
    flexShrink: 0,
  },
  hiddenLabel: { opacity: 0, width: 0, flexGrow: 0 },
  hidden: { display: "none" },
  trigger: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    width: "100%",
    minWidth: 0,
    paddingInline: controls.paddingInline,
    fontSize: type.label,
    color: colors["--text"],
    backgroundColor: {
      default: controls.background,
      ":hover:not(:disabled)": colors["--input"],
    },
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: {
      default: controls.border,
      ':hover:not(:disabled, [aria-invalid="true"])': colors["--line"],
      ':is([aria-invalid="true"])': colors["--danger"],
    },
    borderRadius: shape.control,
    textAlign: "left",
    cursor: { default: "pointer", ":disabled": "not-allowed" },
    opacity: { default: 1, ":disabled": 0.38 },
  },
  value: {
    minWidth: 0,
    flexGrow: 1,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  icon: { display: "flex", color: colors["--muted"], flexShrink: 0 },
  positioner: { zIndex: 200, outline: "none" },
  popup: {
    paddingBlock: 5,
    paddingInline: 5,
    minWidth: "var(--anchor-width)",
    maxHeight: "var(--available-height)",
    overflowY: "auto",
    outline: "none",
  },
  filterPopup: {
    display: "flex",
    flexDirection: "column",
    width: "max(240px, var(--anchor-width))",
    maxHeight: "min(360px, var(--available-height))",
    overflowY: "hidden",
    gap: space.xs,
  },
  filter: { display: "flex", flexShrink: 0, gap: space.xs },
  filterList: { position: "relative", minHeight: 0, overflowY: "auto" },
  filterValue: { whiteSpace: "normal", overflowWrap: "anywhere" },
  empty: {
    paddingBlock: space.md,
    paddingInline: space.md,
    color: colors["--muted"],
    fontSize: type.label,
  },
  item: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    paddingBlock: 7,
    paddingInline: 9,
    borderRadius: shape.control,
    fontSize: type.label,
    cursor: "default",
    outline: "none",
    backgroundColor: {
      default: "transparent",
      ":is([data-highlighted])": colors["--hover"],
    },
    opacity: { default: 1, ":is([data-disabled])": 0.38 },
  },
});
