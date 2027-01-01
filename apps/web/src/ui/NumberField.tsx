import { focusStyles } from "./focus.styles";
import { useControlDisabled } from "./Fieldset";
import { NumberField as BaseNumberField } from "@base-ui/react/number-field";
import * as stylex from "@stylexjs/stylex";
import { useId } from "react";
import { fieldStyles } from "./Field";
import { singleLine } from "./density";
import { colors, compactControl, shape, type } from "./tokens.stylex";

export function NumberField({
  label,
  name = label,
  value,
  min,
  max,
  unit = "px",
  disabled: ownDisabled,
  change,
  step = "any",
  title,
  xstyle,
  size = "default",
  layout = "row",
}: {
  size?: "default" | "reading";
  layout?: "stacked" | "row";
  label: string;
  name?: string;
  value: number;
  min: number;
  max: number;
  unit?: string;
  disabled?: boolean;
  change: (value: number) => void;
  step?: number | "any";
  title?: string;
  xstyle?: stylex.StyleXStyles;
}) {
  const id = useId();
  const disabled = useControlDisabled(ownDisabled);
  const stacked = layout === "stacked";
  const control = (
    <>
      <BaseNumberField.Input
        id={id}
        aria-label={name}
        {...stylex.props(
          styles.input,
          stacked && styles.stackedInput,
          size === "reading" && styles.readingInput,
        )}
      />
      <span {...stylex.props(styles.unit)}>{unit}</span>
    </>
  );
  return (
    <BaseNumberField.Root
      title={title}
      value={value}
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      format={{ useGrouping: false, maximumFractionDigits: 6 }}
      onValueChange={(next) => {
        if (next !== null) change(next);
      }}
      {...stylex.props(
        stacked ? fieldStyles.field : styles.root,
        !stacked && focusStyles.within,
        size === "reading" && styles.reading,
        xstyle,
      )}
    >
      <label
        htmlFor={id}
        {...stylex.props(
          stacked ? fieldStyles.label : styles.label,
          size === "reading" && styles.readingLabel,
        )}
      >
        {label}
      </label>
      {stacked ? (
        <div
          {...stylex.props(
            fieldStyles.input,
            singleLine.default,
            styles.stackedControl,
            focusStyles.within,
          )}
        >
          {control}
        </div>
      ) : (
        control
      )}
    </BaseNumberField.Root>
  );
}
const styles = stylex.create({
  stackedControl: {
    display: "flex",
    alignItems: "center",
    gap: 4,
  },
  stackedInput: { textAlign: "left", fontSize: "inherit", paddingBlock: 0 },
  reading: { minHeight: 36, paddingInline: 0, gap: 12 },
  readingLabel: { width: 148, fontSize: type.body, color: colors["--text"] },
  readingInput: {
    fontSize: type.title,
    textAlign: "left",
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors["--line"],
  },
  root: {
    display: "flex",
    alignItems: "center",
    gap: 4,
    minHeight: compactControl.height,
    minWidth: 0,
    paddingInline: 5,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: {
      default: "transparent",
      ":hover": colors["--line"],
    },
    borderRadius: shape.control,
  },
  label: { flexShrink: 0, fontSize: type.label, color: colors["--muted"] },
  input: {
    flex: "1 1 0",
    minWidth: 0,
    width: "100%",
    paddingBlock: 4,
    paddingInline: 0,
    borderWidth: 0,
    borderRadius: 0,
    backgroundColor: "transparent",
    color: colors["--text"],
    textAlign: "right",
    fontSize: type.label,
    fontVariantNumeric: "tabular-nums",
    outline: { default: "none", ":focus-visible": "none" },
  },
  unit: { color: colors["--muted"], fontSize: type.caption },
});
