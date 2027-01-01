import { Fieldset } from "../ui/Fieldset";
import {
  useLayoutEffect,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { ArrowLeft } from "lucide-react";
import * as stylex from "@stylexjs/stylex";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Text } from "../ui/Text";
import { space } from "../ui/tokens.stylex";

/** Shared framing keeps the same OBS editors usable in Live and the overlay inspector. */
export function ObsSourceEditorSurface({
  presentation,
  title,
  busy,
  dirty,
  onClose,
  finalFocus,
  fallbackFocus,
  children,
}: {
  presentation: "inline" | "dialog" | "embedded";
  title: string;
  busy: boolean;
  dirty: boolean;
  onClose: () => void;
  finalFocus?: RefObject<HTMLElement | null>;
  fallbackFocus?: RefObject<HTMLElement | null>;
  children: ReactNode | ((requestClose: () => void) => ReactNode);
}) {
  const [leaving, setLeaving] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const keepEditing = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (presentation !== "inline") return;
    heading.current?.focus();
  }, [presentation]);
  if (!dirty && leaving) setLeaving(false);
  useLayoutEffect(() => {
    if (!leaving) return;
    returnFocus.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    keepEditing.current?.focus();
  }, [leaving]);
  const requestClose = () => {
    if (busy) return;
    if (dirty) {
      setLeaving(true);
    } else onClose();
  };
  const content =
    typeof children === "function" ? children(requestClose) : children;
  const confirmation = dirty && leaving && (
    <Fieldset aria-label="Unsaved source edits" xstyle={styles.notice}>
      <Text size="small">Discard unapplied edits and close this editor?</Text>
      <div {...stylex.props(styles.header)}>
        <Button
          ref={keepEditing}
          size="small"
          disabled={busy}
          onClick={() => {
            setLeaving(false);
            // Studio can disconnect while a draft field owns focus.
            const target = returnFocus.current;
            if (
              target?.isConnected &&
              target !== document.body &&
              !target.matches(":disabled")
            )
              target.focus();
            else (fallbackFocus?.current ?? heading.current)?.focus();
          }}
        >
          Keep editing
        </Button>
        <Button size="small" variant="danger" disabled={busy} onClick={onClose}>
          Discard edits
        </Button>
      </div>
    </Fieldset>
  );
  if (presentation === "embedded")
    return (
      <section aria-label={title}>
        {confirmation}
        {content}
      </section>
    );
  if (presentation === "dialog")
    return (
      <Dialog
        title={title}
        busy={busy}
        onClose={requestClose}
        finalFocus={finalFocus}
      >
        {confirmation}
        {content}
      </Dialog>
    );
  return (
    <section aria-label={title}>
      <div {...stylex.props(styles.header)}>
        <Button
          size="small"
          variant="quiet"
          disabled={busy}
          onClick={requestClose}
        >
          <ArrowLeft size={14} /> Sources
        </Button>
        <h3 ref={heading} tabIndex={-1} {...stylex.props(styles.title)}>
          {title}
        </h3>
      </div>
      {confirmation}
      {content}
    </section>
  );
}
const styles = stylex.create({
  header: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: space.sm,
    marginBottom: space.md,
  },
  title: {
    marginBlock: 0,
    marginInline: 0,
    fontSize: "inherit",
    overflowWrap: "anywhere",
  },
  notice: { display: "flex", flexDirection: "column", gap: space.sm },
});
