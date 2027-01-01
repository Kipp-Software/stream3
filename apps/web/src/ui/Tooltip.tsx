import { Tooltip as BaseTooltip } from "@base-ui/react/tooltip";
import * as stylex from "@stylexjs/stylex";
import type { ReactElement, ReactNode } from "react";
import { Keycap } from "./Keycap";
import { popupStyles } from "./popup.styles";
import { colors, shape, space, type } from "./tokens.stylex";

export function TooltipProvider({ children }: { children: ReactNode }) {
  return (
    <BaseTooltip.Provider delay={450} timeout={400}>
      {children}
    </BaseTooltip.Provider>
  );
}

export function Tooltip({
  children,
  label,
  shortcut,
  disabled,
}: {
  children: ReactElement;
  label: string;
  shortcut?: string;
  disabled?: boolean;
}) {
  return (
    <BaseTooltip.Root
      disabled={disabled}
      onOpenChange={(open, details) => {
        // A neighboring hint can open instantly over a disabled control.
        // Keep focus events connected when the control is re-enabled.
        if (open && details.trigger?.matches(":disabled")) details.cancel();
        // A hint must not consume the Escape intended for its dialog or popover.
        if (details.reason === "escape-key") details.allowPropagation();
      }}
    >
      <BaseTooltip.Trigger render={children} />
      <BaseTooltip.Portal>
        <BaseTooltip.Positioner
          sideOffset={6}
          collisionPadding={8}
          {...stylex.props(styles.positioner)}
        >
          <BaseTooltip.Popup
            {...stylex.props(popupStyles.surface, styles.popup)}
          >
            {label}
            {shortcut && <Keycap>{shortcut}</Keycap>}
          </BaseTooltip.Popup>
        </BaseTooltip.Positioner>
      </BaseTooltip.Portal>
    </BaseTooltip.Root>
  );
}

const styles = stylex.create({
  positioner: { zIndex: 300 },
  popup: {
    display: "flex",
    gap: space.sm,
    alignItems: "center",
    maxWidth: "min(280px, var(--available-width))",
    overflowWrap: "anywhere",
    paddingBlock: space.xs,
    paddingInline: space.md,
    backgroundColor: colors["--raised"],
    borderRadius: shape.control,
    fontSize: type.label,
    lineHeight: 1.45,
    opacity: {
      default: 1,
      ":is([data-starting-style], [data-ending-style])": 0,
    },
    transitionProperty: "opacity",
    transitionDuration: {
      default: "90ms",
      ":is([data-instant])": "0ms",
      "@media (prefers-reduced-motion: reduce)": "0ms",
    },
  },
});
