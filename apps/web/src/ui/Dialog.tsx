import { AlertDialog } from "@base-ui/react/alert-dialog";
import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import * as stylex from "@stylexjs/stylex";
import { X } from "lucide-react";
import {
  useEffect,
  useRef,
  type ComponentProps,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from "react";
import { ActionGroup } from "./ActionGroup";
import { Button } from "./Button";
import { Text } from "./Text";
import { colors, shape, space, type } from "./tokens.stylex";

// Base UI also uses role="dialog" for non-modal notifications.
export function hasOpenDialog() {
  return !!document.querySelector(
    '[role="dialog"]:not([aria-modal="false"]),[role="alertdialog"]',
  );
}

type ModalProps = Omit<
  ComponentProps<"div">,
  "title" | "className" | "style"
> & {
  xstyle?: stylex.StyleXStyles;
  busy?: boolean;
  dismissOnOutsidePress?: boolean;
  initialFocus?: RefObject<HTMLElement | null>;
  finalFocus?: ComponentProps<typeof BaseDialog.Popup>["finalFocus"];
} & (
    | { trigger: ReactElement; onClose?: never }
    | { trigger?: never; onClose: () => void }
  );
export function Modal({
  children,
  trigger,
  onClose,
  busy = false,
  dismissOnOutsidePress = false,
  initialFocus,
  finalFocus,
  xstyle,
  ...props
}: ModalProps) {
  const sx = stylex.props(styles.popup, xstyle);
  return (
    <BaseDialog.Root
      open={trigger ? undefined : true}
      disablePointerDismissal={!dismissOnOutsidePress}
      onOpenChange={(open, details) => {
        if (open) return;
        if (busy) details.cancel();
        else onClose?.();
      }}
    >
      {trigger && <BaseDialog.Trigger render={trigger} />}
      <BaseDialog.Portal>
        <BaseDialog.Backdrop {...stylex.props(styles.backdrop)} />
        <BaseDialog.Popup
          {...props}
          initialFocus={initialFocus}
          finalFocus={finalFocus}
          {...sx}
        >
          {children}
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}
export function Dialog({
  title,
  children,
  ...props
}: ModalProps & { title: string }) {
  return (
    <Modal {...props}>
      <header {...stylex.props(styles.edge, styles.heading)}>
        <BaseDialog.Title {...stylex.props(styles.title)}>
          {title}
        </BaseDialog.Title>
        <BaseDialog.Close
          render={<Button variant="quiet" size="icon" />}
          disabled={props.busy}
          aria-label="Close"
          title="Close"
        >
          <X size={15} />
        </BaseDialog.Close>
      </header>
      {children}
    </Modal>
  );
}
/** The caller retains the reviewed target and closes only when the operation permits it. */
export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  variant = "danger",
  busy = false,
  disabled,
  error,
  finalFocus,
  onClose,
  onConfirm,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  variant?: "danger" | "primary";
  busy?: boolean;
  disabled?: boolean;
  error?: string;
  finalFocus?: ComponentProps<typeof AlertDialog.Popup>["finalFocus"];
  onClose: () => void;
  onConfirm: () => void;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  // A pending operation disables both buttons. Restore a safe keyboard
  // starting point if it fails and the confirmation remains open.
  useEffect(() => {
    if (error && !busy) cancel.current?.focus();
  }, [busy, error]);
  return (
    <AlertDialog.Root
      open
      onOpenChange={(open, details) => {
        if (open) return;
        if (busy) details.cancel();
        else onClose();
      }}
    >
      <AlertDialog.Portal>
        <AlertDialog.Backdrop
          {...stylex.props(styles.backdrop, styles.confirmBackdrop)}
        />
        <AlertDialog.Popup
          initialFocus={cancel}
          finalFocus={finalFocus}
          {...stylex.props(styles.popup, styles.confirmation)}
        >
          <header {...stylex.props(styles.edge, styles.heading)}>
            <AlertDialog.Title {...stylex.props(styles.title)}>
              {title}
            </AlertDialog.Title>
          </header>
          <AlertDialog.Description {...stylex.props(styles.description)}>
            {description}
          </AlertDialog.Description>
          {error && (
            <Text as="p" role="alert" tone="danger">
              {error}
            </Text>
          )}
          <DialogActions>
            <AlertDialog.Close
              ref={cancel}
              disabled={busy}
              render={<Button type="button" size="small" />}
            >
              Cancel
            </AlertDialog.Close>
            <Button
              type="button"
              size="small"
              variant={variant}
              disabled={disabled}
              loading={busy}
              onClick={onConfirm}
            >
              {confirmLabel}
            </Button>
          </DialogActions>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
export function DialogActions({
  children,
  inline = false,
}: {
  children: ReactNode;
  inline?: boolean;
}) {
  const actions = <ActionGroup align="end">{children}</ActionGroup>;
  return inline ? (
    <div {...stylex.props(styles.actions)}>{actions}</div>
  ) : (
    <DialogFooter xstyle={styles.actions}>{actions}</DialogFooter>
  );
}
export function DialogFooter({
  children,
  xstyle,
}: {
  children: ReactNode;
  xstyle?: stylex.StyleXStyles;
}) {
  return (
    <footer
      data-dialog-footer=""
      {...stylex.props(styles.edge, styles.footer, xstyle)}
    >
      {children}
    </footer>
  );
}
// Editors with anchored actions share the scrolling body and let the footer stay visible.
export const dialogLayout = stylex.create({
  column: { display: "flex", flexDirection: "column", overflow: "hidden" },
  compact: { "--dialog-inset": space.xl, paddingInline: space.xl },
  wide: { width: 560 },
  scroll: {
    minHeight: 0,
    overflowY: "auto",
    display: "flex",
    flexDirection: "column",
    gap: space.lg,
    paddingBottom: space.lg,
  },
});
const styles = stylex.create({
  // Extend the divider through the popup padding while keeping its content aligned.
  edge: {
    marginInline: "calc(-1 * var(--dialog-inset))",
    paddingInline: "var(--dialog-inset)",
  },
  footer: {
    flexShrink: 0,
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors["--line"],
    paddingTop: space.sm,
  },
  backdrop: {
    position: "fixed",
    inset: 0,
    zIndex: 100,
    backgroundColor: "#0008",
  },
  popup: {
    position: "fixed",
    marginBlock: 0,
    marginInline: 0,
    zIndex: 101,
    top: "50%",
    left: "50%",
    transform: "translate(-50%, -50%)",
    width: 440,
    maxWidth: "calc(100vw - 32px)",
    maxHeight: "calc(100dvh - 32px)",
    overflowY: "auto",
    "--dialog-inset": space.section,
    paddingBottom: {
      default: "var(--dialog-inset)",
      ":has([data-dialog-footer])": space.sm,
    },
    paddingInline: "var(--dialog-inset)",
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors["--line"],
    borderRadius: shape.popup,
    backgroundColor: colors["--panel"],
    color: colors["--text"],
    boxShadow: "0 16px 64px #0004",
    outline: "none",
  },
  heading: {
    flexShrink: 0,
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.lg,
    paddingBlock: space.sm,
    marginBottom: space.lg,
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors["--line"],
  },
  title: {
    marginBlock: 0,
    marginInline: 0,
    overflowWrap: "anywhere",
    fontSize: type.title,
    fontWeight: 600,
  },
  // A discard confirmation can open above an existing editor dialog.
  confirmBackdrop: { zIndex: 102 },
  confirmation: { zIndex: 103, overflowWrap: "anywhere" },
  description: {
    marginTop: 0,
    marginBottom: 0,
    fontSize: type.body,
    lineHeight: 1.5,
  },
  actions: { marginTop: space.lg },
});
