import { ToggleGroup } from "@base-ui/react/toggle-group";
import { Toggle } from "@base-ui/react/toggle";
import * as stylex from "@stylexjs/stylex";
import type { ReactElement, ReactNode } from "react";
import { Button } from "./Button";
import { useControlDisabled } from "./Fieldset";
import { selectionStyles } from "./selection.styles";
import { colors } from "./tokens.stylex";

type Option<T> = { value: T; disabled?: boolean } & (
  | { label: ReactNode; icon?: never }
  | { label: string; icon: ReactElement }
);

export function SegmentedControl<T extends string>({
  label,
  value,
  options,
  onValueChange,
  disabled: ownDisabled,
  xstyle,
}: {
  label: string;
  value: T;
  options: readonly Option<T>[];
  onValueChange: (value: T) => void;
  disabled?: boolean;
  xstyle?: stylex.StyleXStyles;
}) {
  const disabled = useControlDisabled(ownDisabled);
  return (
    <ToggleGroup
      aria-label={label}
      value={[value]}
      disabled={disabled}
      onValueChange={(next, details) => {
        if (!next.length) return details.cancel();
        onValueChange(next[0]);
      }}
      {...stylex.props(selectionStyles.list, styles.root, xstyle)}
    >
      {options.map((option) => (
        <Toggle
          key={option.value}
          value={option.value}
          disabled={option.disabled}
          render={
            <Button
              variant="quiet"
              size={option.icon ? "icon" : "small"}
              aria-label={option.icon ? option.label : undefined}
              xstyle={[selectionStyles.option, styles.option]}
            />
          }
        >
          {option.icon ?? option.label}
        </Toggle>
      ))}
      <span
        aria-hidden="true"
        {...stylex.props(selectionStyles.indicator, styles.indicator)}
      />
    </ToggleGroup>
  );
}
const styles = stylex.create({
  // ToggleGroup has no indicator part. Scope the anchor to this group so the
  // highlight follows its pressed button through wrapping and label changes.
  root: { flexWrap: "wrap", anchorScope: "--pressed-option" },
  indicator: {
    positionAnchor: "--pressed-option",
    top: "anchor(top)",
    right: "anchor(right)",
    bottom: "anchor(bottom)",
    left: "anchor(left)",
    transitionProperty: "inset",
  },
  option: {
    anchorName: { default: "none", ":is([data-pressed])": "--pressed-option" },
    color: {
      default: colors["--muted"],
      ":is([data-pressed])": colors["--text"],
    },
  },
});
