import { Toast } from "@base-ui/react/toast";
import * as stylex from "@stylexjs/stylex";
import { CircleCheck, X } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { Button } from "./Button";
import { focusStyles } from "./focus.styles";
import { colors, space, type } from "./tokens.stylex";

export function Notifications({ children }: { children: ReactNode }) {
  return (
    <Toast.Provider timeout={4000} limit={3}>
      {children}
      <NotificationStack />
    </Toast.Provider>
  );
}

export function useNotice() {
  const { add } = Toast.useToastManager();
  return (title: string) => {
    add({ title });
  };
}

function NotificationStack() {
  const { toasts, close } = Toast.useToastManager();
  useEffect(() => {
    // Retire overflow even while hovering pauses the remaining cards' timers.
    for (const toast of toasts) {
      if (toast.limited && toast.transitionStatus !== "ending") close(toast.id);
    }
  }, [toasts, close]);
  return (
    <Toast.Portal>
      <Toast.Viewport
        {...stylex.props(
          focusStyles.visible,
          styles.viewport,
          styles.viewportHeight(
            toasts
              .filter(
                (toast) =>
                  !toast.limited && toast.transitionStatus !== "ending",
              )
              .reduce((height, toast) => height + (toast.height ?? 0) + 12, 0),
          ),
        )}
      >
        {toasts.map((toast) => (
          <Toast.Root
            key={toast.id}
            toast={toast}
            swipeDirection="down"
            {...stylex.props(styles.card, focusStyles.onAccent)}
          >
            <Toast.Content {...stylex.props(styles.content)}>
              <CircleCheck
                size={18}
                aria-hidden="true"
                {...stylex.props(styles.icon)}
              />
              <Toast.Title {...stylex.props(styles.title)} />
              <Toast.Close
                render={
                  <Button
                    variant="quiet"
                    size="icon"
                    aria-label="Dismiss notification"
                    title="Dismiss notification"
                    xstyle={[styles.close, focusStyles.onAccent]}
                  />
                }
              >
                <X size={13} />
              </Toast.Close>
            </Toast.Content>
          </Toast.Root>
        ))}
      </Toast.Viewport>
    </Toast.Portal>
  );
}

const styles = stylex.create({
  viewport: {
    position: "fixed",
    bottom: 44,
    left: "50%",
    transform: "translateX(-50%)",
    width: "min(384px, calc(100vw - 48px))",
    zIndex: 100,
    outlineOffset: 3,
    borderRadius: 16,
  },
  viewportHeight: (height: number) => ({
    height: {
      default: "var(--toast-frontmost-height, 0px)",
      ":is([data-expanded])": height,
    },
  }),
  card: {
    position: "absolute",
    bottom: 0,
    width: "100%",
    boxSizing: "border-box",
    height: {
      default: "var(--toast-frontmost-height, var(--toast-height))",
      ":is([data-expanded])": "var(--toast-height)",
    },
    backgroundColor: colors["--text"],
    color: colors["--bg"],
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: `color-mix(in srgb, ${colors["--bg"]} 18%, ${colors["--text"]})`,
    borderRadius: 16,
    boxShadow: "0 10px 15px -3px #0002, 0 4px 6px -4px #0002",
    transformOrigin: "bottom center",
    zIndex: "calc(100 - var(--toast-index))",
    opacity: {
      default: 1,
      ":is([data-starting-style], [data-ending-style], [data-limited])": 0,
    },
    transform: {
      default:
        "translateY(calc(var(--toast-swipe-movement-y) - var(--toast-index) * 12px - var(--toast-index) * 0.1 * var(--toast-frontmost-height, var(--toast-height)))) scale(max(0, calc(1 - var(--toast-index) * 0.1)))",
      ":is([data-expanded])":
        "translateY(calc(-1 * var(--toast-offset-y) - var(--toast-index) * 12px + var(--toast-swipe-movement-y)))",
      ":is([data-starting-style], [data-ending-style])": "translateY(150%)",
    },
    transitionProperty: "transform, opacity, height",
    transitionDuration: {
      default: "350ms, 250ms, 150ms",
      "@media (prefers-reduced-motion: reduce)": "0ms",
    },
    transitionTimingFunction: "cubic-bezier(0.22, 1, 0.36, 1)",
    userSelect: "none",
  },
  content: {
    display: "flex",
    alignItems: "center",
    gap: space.lg,
    paddingBlock: space.xl,
    paddingInline: space.xl,
    opacity: { default: 1, ":is([data-behind]:not([data-expanded]))": 0 },
    transition: {
      default: "opacity 120ms ease-out",
      "@media (prefers-reduced-motion: reduce)": "none",
    },
  },
  title: {
    flex: 1,
    minWidth: 0,
    fontSize: type.title,
    lineHeight: 1.5,
    fontWeight: 500,
    overflowWrap: "anywhere",
  },
  icon: { color: "inherit", flexShrink: 0 },
  close: {
    width: 28,
    height: 28,
    flexShrink: 0,
    color: "inherit",
    backgroundColor: {
      default: "transparent",
      ":hover": `color-mix(in srgb, ${colors["--bg"]} 10%, transparent)`,
    },
  },
});
