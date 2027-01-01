import * as stylex from "@stylexjs/stylex";
import { Fieldset as BaseFieldset } from "@base-ui/react/fieldset";
import { createContext, useContext, type ComponentPropsWithRef } from "react";
import { compactControls } from "./density";

// Composite controls render spans/divs, so native fieldset inheritance alone
// cannot disable their interactions. One scope owns the inherited state.
const DisabledContext = createContext(false);
export function useControlDisabled(disabled?: boolean) {
  return useContext(DisabledContext) || !!disabled;
}
export function Fieldset({
  disabled: ownDisabled,
  xstyle,
  compact = false,
  ...props
}: Omit<ComponentPropsWithRef<"fieldset">, "className" | "style"> & {
  xstyle?: stylex.StyleXStyles;
  compact?: boolean;
}) {
  const disabled = useControlDisabled(ownDisabled);
  const sx = stylex.props(compact && compactControls, xstyle);
  return (
    <DisabledContext value={disabled}>
      <BaseFieldset.Root {...props} disabled={disabled} {...sx} />
    </DisabledContext>
  );
}
