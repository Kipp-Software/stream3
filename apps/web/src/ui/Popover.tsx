import { Popover as BasePopover } from "@base-ui/react/popover";
import * as stylex from "@stylexjs/stylex";
import { X } from "lucide-react";
import { useRef, type ComponentProps, type ReactNode } from "react";
import { Button } from "./Button";
import { popupStyles } from "./popup.styles";
import { colors, space, type } from "./tokens.stylex";
export function Popover({
  children,
  open,
  onOpenChange,
  dismissible = true,
}: {
  children: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  dismissible?: boolean;
}) {
  const escapeTrigger = useRef<HTMLElement | null>(null);
  return (
    <BasePopover.Root
      open={open}
      onOpenChange={(next, details) => {
        if (!next && !dismissible) {
          details.cancel();
          return;
        }
        escapeTrigger.current =
          details.reason === "escape-key" &&
          details.trigger instanceof HTMLElement
            ? details.trigger
            : null;
        onOpenChange?.(next);
      }}
      onOpenChangeComplete={(visible) => {
        const trigger = escapeTrigger.current;
        if (visible || !trigger) return;
        // A rapid reopen during an outside-press exit can suppress Base UI's
        // return on the next Escape. Respect any focus it already restored.
        requestAnimationFrame(() => {
          if (escapeTrigger.current !== trigger) return;
          escapeTrigger.current = null;
          const doc = trigger.ownerDocument;
          if (trigger.isConnected && doc.activeElement === doc.body)
            trigger.focus({ preventScroll: true });
        });
      }}
    >
      {children}
    </BasePopover.Root>
  );
}
export const PopoverTrigger = BasePopover.Trigger;
export function PopoverPanel({
  title,
  children,
  width = 390,
  showHeader = true,
  side = "bottom",
  initialFocus,
  finalFocus,
  attached = false,
}: {
  title: string;
  children: ReactNode;
  width?: number;
  attached?: boolean;
  showHeader?: boolean;
  side?: "bottom" | "right";
  initialFocus?: ComponentProps<typeof BasePopover.Popup>["initialFocus"];
  finalFocus?: ComponentProps<typeof BasePopover.Popup>["finalFocus"];
}) {
  return (
    <BasePopover.Portal>
      <BasePopover.Positioner
        side={attached ? "bottom" : side}
        align="start"
        sideOffset={attached ? 0 : 6}
        collisionPadding={12}
        collisionAvoidance={
          attached
            ? { side: "none", align: "none", fallbackAxisSide: "none" }
            : { side: "flip", align: "shift" }
        }
        {...stylex.props(styles.positioner)}
      >
        <BasePopover.Popup
          initialFocus={initialFocus}
          finalFocus={finalFocus}
          aria-label={showHeader ? undefined : title}
          {...stylex.props(
            popupStyles.surface,
            styles.popup,
            styles.width(width),
            attached && styles.attached,
          )}
        >
          {showHeader && (
            <div {...stylex.props(styles.heading)}>
              <BasePopover.Title {...stylex.props(styles.title)}>
                {title}
              </BasePopover.Title>
              <BasePopover.Close
                render={<Button variant="quiet" size="icon" />}
                aria-label="Close"
                title="Close"
              >
                <X size={14} />
              </BasePopover.Close>
            </div>
          )}
          {children}
        </BasePopover.Popup>
      </BasePopover.Positioner>
    </BasePopover.Portal>
  );
}
export function PopoverFooter({
  children,
  spread = false,
}: {
  children: ReactNode;
  spread?: boolean;
}) {
  return (
    <footer {...stylex.props(styles.footer, spread && styles.spread)}>
      {children}
    </footer>
  );
}
const styles = stylex.create({
  footer: {
    display: "flex",
    justifyContent: "flex-end",
    flexShrink: 0,
    gap: space.sm,
    paddingBlock: space.md,
    paddingInline: space.md,
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors["--line"],
  },
  spread: { justifyContent: "space-between" },
  positioner: { zIndex: 100 },
  popup: {
    maxWidth: "calc(100vw - 24px)",
    maxHeight: "min(680px, var(--available-height))",
    display: "flex",
    flexDirection: "column",
    fontSize: type.body,
    overflow: "hidden",
    transformOrigin: "var(--transform-origin)",
    transitionProperty: "opacity, transform",
    transitionDuration: {
      default: "150ms",
      "@media (prefers-reduced-motion: reduce)": "0ms",
    },
    opacity: {
      default: 1,
      ":is([data-starting-style], [data-ending-style])": 0,
    },
    transform: {
      default: "none",
      ":is([data-starting-style], [data-ending-style])":
        "translateY(-6px) scaleY(0.97)",
    },
  },
  attached: {
    width: "var(--anchor-width)",
    maxWidth: "var(--anchor-width)",
    borderTopLeftRadius: 0,
    borderTopRightRadius: 0,
    borderTopWidth: 0,
    transform: "none",
    transitionProperty: "opacity",
  },
  width: (width: number) => ({ width }),
  heading: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    flexShrink: 0,
    paddingBlock: space.lg,
    paddingInline: space.lg,
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors["--line"],
  },
  title: {
    fontSize: type.body,
    fontWeight: 600,
    marginBlock: 0,
    marginInline: 0,
  },
});
