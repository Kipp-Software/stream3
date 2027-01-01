import * as stylex from "@stylexjs/stylex";
import { useId, useState } from "react";
import { fieldStyles, Input } from "./Field";
import { focusStyles } from "./focus.styles";
import { colors, shape, type } from "./tokens.stylex";

const validColor = /^(#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?|transparent)$/;

export function ColorField({
  label,
  value,
  change,
  live = false,
}: {
  label: string;
  value: string;
  change: (value: string) => void;
  live?: boolean;
}) {
  const id = useId();
  const [text, setText] = useState(value);
  const [previousValue, setPreviousValue] = useState(value);
  if (previousValue !== value) {
    setPreviousValue(value);
    setText(value);
  }
  const valid = validColor.test(text);
  return (
    <div {...stylex.props(fieldStyles.field, fieldStyles.row)}>
      <label htmlFor={id} {...stylex.props(fieldStyles.label)}>
        {label}
      </label>
      <div {...stylex.props(styles.control)}>
        <span
          {...stylex.props(
            styles.swatch,
            styles.color(value),
            focusStyles.within,
          )}
        >
          <Input
            aria-label={`${label} picker`}
            type="color"
            value={value === "transparent" ? "#ffffff" : value.slice(0, 7)}
            onChange={(event) => {
              // The native picker edits RGB only.
              const next =
                event.currentTarget.value +
                (value.length === 9 ? value.slice(7) : "");
              setText(next);
              change(next);
            }}
            xstyle={styles.picker}
          />
        </span>
        <Input
          id={id}
          aria-label={`${label} value`}
          value={text}
          aria-invalid={!valid}
          aria-describedby={valid ? undefined : `${id}-error`}
          onChange={(event) => {
            const next = event.target.value;
            setText(next);
            if (live && validColor.test(next)) change(next);
          }}
          onBlur={() => {
            if (!live && valid) change(text);
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            if (valid) event.currentTarget.blur();
          }}
          spellCheck={false}
          xstyle={styles.input}
        />
      </div>
      {!valid && (
        <output id={`${id}-error`} {...stylex.props(fieldStyles.error)}>
          Use a six- or eight-digit hex color, or transparent.
        </output>
      )}
    </div>
  );
}
const styles = stylex.create({
  control: { display: "flex", alignItems: "center", gap: 5, minWidth: 0 },
  swatch: {
    position: "relative",
    flexShrink: 0,
    width: 18,
    height: 18,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors["--line"],
    borderRadius: shape.control,
    overflow: "hidden",
  },
  color: (value: string) => ({ backgroundColor: value }),
  picker: {
    position: "absolute",
    inset: 0,
    width: "100%",
    height: "100%",
    opacity: 0,
    paddingBlock: 0,
    paddingInline: 0,
    cursor: "pointer",
  },
  input: {
    paddingBlock: 4,
    paddingInline: 6,
    fontSize: type.label,
    fontVariantNumeric: "tabular-nums",
  },
});
