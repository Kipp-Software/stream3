import * as stylex from "@stylexjs/stylex";
import { colors, compactControl, controls } from "../ui/tokens.stylex";

/** Automation properties share one compact label/control grid and visible input surface. */
export const automationForm = stylex.create({
  field: {
    gridTemplateColumns: "104px minmax(0, 1fr)",
    gap: 8,
    minHeight: compactControl.height,
  },
  number: {
    borderColor: colors["--line"],
    backgroundColor: colors["--input"],
    minHeight: compactControl.height,
    paddingInline: 6,
  },
  valueType: { width: 100, flexShrink: 0 },
  value: { flex: 1, width: "auto" },
});
export const automationControls = stylex.createTheme(controls, {
  height: compactControl.height,
  paddingBlock: compactControl.paddingBlock,
  paddingInline: compactControl.paddingInline,
  background: colors["--input"],
  border: colors["--line"],
});
