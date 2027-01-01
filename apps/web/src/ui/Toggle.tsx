import { useControlDisabled } from "./Fieldset";
import { Toggle as BaseToggle } from "@base-ui/react/toggle";
import * as stylex from "@stylexjs/stylex";
import type { ComponentProps } from "react";
import { Button } from "./Button";
import { colors } from "./tokens.stylex";

type ToggleProps = Omit<
  ComponentProps<typeof Button>,
  "onChange" | "aria-pressed"
> & {
  pressed: boolean;
  highlight?: boolean;
  onPressedChange: (pressed: boolean) => void;
};
export function Toggle({
  pressed,
  highlight = true,
  onPressedChange,
  xstyle,
  ...props
}: ToggleProps) {
  const disabled = useControlDisabled(props.disabled);
  return (
    <BaseToggle
      disabled={disabled}
      pressed={pressed}
      onPressedChange={onPressedChange}
      render={
        <Button
          {...props}
          disabled={disabled}
          xstyle={[highlight && pressed && styles.pressed, xstyle]}
        />
      }
    />
  );
}
const styles = stylex.create({
  pressed: {
    backgroundColor: {
      default: `color-mix(in srgb, ${colors["--accent"]} 14%, ${colors["--panel"]})`,
      ":hover:not(:disabled)": `color-mix(in srgb, ${colors["--accent"]} 22%, ${colors["--panel"]})`,
    },
    color: colors["--accent"],
    borderColor: colors["--accent"],
  },
});
