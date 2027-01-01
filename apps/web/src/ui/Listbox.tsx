import { ListboxPreview as BaseListbox } from "@base-ui/react/listbox";
import * as stylex from "@stylexjs/stylex";
import { Check } from "lucide-react";
import { ListItemButton } from "./ListItemButton";
import { Text } from "./Text";
import type { ComponentProps, ReactNode, Ref } from "react";
import { useControlDisabled } from "./Fieldset";
import { focusStyles } from "./focus.styles";
import { navigationStyles } from "./navigation.styles";
import { colors, shape, type } from "./tokens.stylex";

// Moving focus must not switch the active editor until the user confirms.
export function Listbox({
  label,
  value,
  onValueChange,
  children,
  xstyle,
}: {
  label: string;
  value: string | null;
  onValueChange: (id: string) => void;
  children: ReactNode;
  xstyle?: stylex.StyleXStyles;
}) {
  const disabled = useControlDisabled();
  return (
    <BaseListbox.Root<string>
      value={value}
      disabled={disabled}
      onValueChange={(id) => {
        if (id !== null) onValueChange(id);
      }}
    >
      <BaseListbox.List
        aria-label={label}
        {...stylex.props(focusStyles.visible, xstyle)}
      >
        {children}
      </BaseListbox.List>
    </BaseListbox.Root>
  );
}

export function ListboxItem({
  ref,
  value,
  label,
  children,
  xstyle,
}: {
  ref?: Ref<HTMLElement>;
  value: string;
  label: string;
  children?: ReactNode;
  xstyle?: stylex.StyleXStyles;
}) {
  return (
    <BaseListbox.Item
      ref={ref}
      value={value}
      label={label}
      {...stylex.props(
        navigationStyles.row,
        styles.item,
        focusStyles.visible,
        xstyle,
      )}
    >
      {children ?? (
        <>
          <span title={label} {...stylex.props(styles.label)}>
            {label}
          </span>
          <BaseListbox.ItemIndicator>
            <Check size={14} aria-hidden="true" />
          </BaseListbox.ItemIndicator>
        </>
      )}
    </BaseListbox.Item>
  );
}

const styles = stylex.create({
  item: {
    display: "flex",
    alignItems: "center",
    minWidth: 0,
    borderRadius: shape.control,
    fontSize: type.body,
    cursor: { default: "pointer", ":is([data-disabled])": "not-allowed" },
    userSelect: "none",
    opacity: { default: 1, ":is([data-disabled])": 0.38 },
    backgroundColor: {
      default: "transparent",
      ":hover:not([data-disabled], [data-selected])": colors["--hover"],
      ":is([data-selected])": colors["--raised"],
    },
  },
  label: {
    flex: 1,
    fontWeight: 500,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
});

export function ListboxGroup({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <BaseListbox.Group>
      <BaseListbox.GroupLabel>
        <Text size="small" tone="muted">
          {label}
        </Text>
      </BaseListbox.GroupLabel>
      {children}
    </BaseListbox.Group>
  );
}

export function ListboxRow({
  value,
  title,
  ...props
}: Pick<
  ComponentProps<typeof ListItemButton>,
  "leading" | "reserveIconSpace" | "description" | "trailing"
> & {
  value: string;
  title: string;
}) {
  return (
    <BaseListbox.Item
      value={value}
      label={title}
      nativeButton
      render={<ListItemButton {...props} title={title} />}
    />
  );
}
