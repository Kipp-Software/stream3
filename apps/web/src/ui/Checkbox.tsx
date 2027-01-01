import { useControlDisabled } from "./Fieldset";
import { focusStyles } from "./focus.styles";
import { Checkbox as BaseCheckbox } from "@base-ui/react/checkbox";
import { CheckboxGroup as BaseCheckboxGroup } from "@base-ui/react/checkbox-group";
import * as stylex from "@stylexjs/stylex";
import { Check, Minus } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { colors, space, type } from "./tokens.stylex";
export function CheckboxGroup({
  label,
  xstyle,
  selectAll,
  value,
  onValueChange,
  children,
  disabled: ownDisabled,
}: {
  label: string;
  value: string[];
  onValueChange: (value: string[]) => void;
  selectAll?: { label: string; values: string[] };
  disabled?: boolean;
  children: ReactNode;
  xstyle?: stylex.StyleXStyles;
}) {
  const disabled = useControlDisabled(ownDisabled);
  return (
    <BaseCheckboxGroup
      aria-label={label}
      value={value}
      onValueChange={(next, details) => {
        // Accept Base UI's enabled-only toggle through the controlled value.
        // Skip remembering a mixed selection for a third parent click.
        if (selectAll) details.cancel();
        onValueChange(next);
      }}
      allValues={selectAll?.values}
      disabled={disabled}
      {...stylex.props(xstyle)}
    >
      {selectAll && (
        <label {...stylex.props(styles.label)}>
          <CheckboxControl parent disabled={!selectAll.values.length} />
          <span>{selectAll.label}</span>
        </label>
      )}
      {children}
    </BaseCheckboxGroup>
  );
}

export function Checkbox({
  onCheckedChange,
  ...props
}: Omit<
  ComponentProps<typeof BaseCheckbox.Root>,
  "className" | "style" | "parent" | "onCheckedChange"
> & {
  onCheckedChange?: (checked: boolean) => void;
}) {
  return (
    <CheckboxControl
      {...props}
      onCheckedChange={(checked) => onCheckedChange?.(checked)}
    />
  );
}
function CheckboxControl(
  props: Omit<ComponentProps<typeof BaseCheckbox.Root>, "className" | "style">,
) {
  const disabled = useControlDisabled(props.disabled);
  return (
    <BaseCheckbox.Root
      {...props}
      disabled={disabled}
      value={props.parent ? undefined : (props.value ?? "on")}
      {...stylex.props(
        stylex.defaultMarker(),
        styles.root,
        focusStyles.visible,
      )}
    >
      <span aria-hidden="true" {...stylex.props(styles.box)}>
        <BaseCheckbox.Indicator
          {...stylex.props(styles.indicator)}
          render={(indicator, state) => (
            <span {...indicator}>
              {state.indeterminate ? <Minus size={11} /> : <Check size={11} />}
            </span>
          )}
        />
      </span>
    </BaseCheckbox.Root>
  );
}
export function CheckboxField({
  label,
  ...props
}: ComponentProps<typeof Checkbox> & { label: ReactNode }) {
  return (
    <label {...stylex.props(styles.label)}>
      <Checkbox {...props} />
      <span>{label}</span>
    </label>
  );
}
const styles = stylex.create({
  label: {
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    color: colors["--text"],
    fontSize: type.body,
  },
  root: {
    display: "inline-flex",
    position: "relative",
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "center",
    width: 24,
    height: 24,
    borderWidth: 0,
    paddingBlock: 0,
    paddingInline: 0,
    backgroundColor: "transparent",
    color: colors["--accent-ink"],
    opacity: { default: 1, ":is([data-disabled])": 0.38 },
    cursor: { default: "pointer", ":is([data-disabled])": "not-allowed" },
  },
  box: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    width: 14,
    height: 14,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: {
      default: colors["--control-outline"],
      [stylex.when.ancestor(":is([data-checked], [data-indeterminate])")]:
        colors["--accent"],
    },
    borderRadius: 3,
    backgroundColor: {
      default: colors["--input"],
      [stylex.when.ancestor(":is([data-checked], [data-indeterminate])")]:
        colors["--accent"],
    },
  },
  indicator: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
});
