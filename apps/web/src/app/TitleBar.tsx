import * as stylex from "@stylexjs/stylex";
import { ArrowUpRight, ChevronDown, Search, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button, IconButton } from "../ui/Button";
import { Keycap } from "../ui/Keycap";
import { TitleBarWordmark } from "../ui/Wordmark";
import { MockInspector } from "./MockInspector";
import { workspaceStyles as styles } from "../ui/workspace.styles";

export function TitleBar({
  theme,
  onJump,
  pending,
  children,
}: {
  theme: string;
  onJump?: () => void;
  pending?: { label: string; follow?: () => void; dismiss: () => void };
  children?: ReactNode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const openMenu = window.stream3?.openMenu;
  const wordmark = <TitleBarWordmark theme={theme} />;
  return (
    <header {...stylex.props(styles.topbar, stylex.defaultMarker())}>
      <div {...stylex.props(styles.titleBarContent)}>
        {openMenu ? (
          <Button
            type="button"
            variant="quiet"
            size="small"
            xstyle={styles.titleBarTrigger}
            aria-label="stream3 menu"
            title="stream3 menu"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={async (event) => {
              if (menuOpen) return;
              const { left, bottom } =
                event.currentTarget.getBoundingClientRect();
              setMenuOpen(true);
              try {
                await openMenu(left, bottom);
              } finally {
                setMenuOpen(false);
              }
            }}
          >
            {wordmark}
            <ChevronDown size={12} />
          </Button>
        ) : (
          wordmark
        )}
        {window.stream3?.mockLab && (
          <MockInspector lab={window.stream3.mockLab} />
        )}
        {pending ? (
          <div {...stylex.props(styles.pendingLink)}>
            <Button
              size="small"
              variant="secondary"
              title={pending.label}
              aria-label={pending.label}
              disabled={!pending.follow}
              onClick={pending.follow}
              xstyle={styles.pendingAction}
            >
              <ArrowUpRight size={14} />
              <span {...stylex.props(styles.pendingLabel)}>
                {pending.label}
              </span>
            </Button>
            <IconButton
              variant="quiet"
              label="Dismiss link"
              onClick={pending.dismiss}
            >
              <X size={14} />
            </IconButton>
          </div>
        ) : (
          onJump && (
            <Button
              variant="secondary"
              size="small"
              aria-label="Jump to"
              aria-haspopup="dialog"
              aria-keyshortcuts="Meta+K Control+K"
              title="Jump to a page, connection or overlay"
              xstyle={styles.jump}
              onClick={onJump}
            >
              <Search size={14} />
              <span {...stylex.props(styles.jumpLabel)}>Jump to…</span>
              <Keycap>
                {navigator.platform.startsWith("Mac") ? "⌘ K" : "Ctrl K"}
              </Keycap>
            </Button>
          )
        )}
        {children && (
          <div {...stylex.props(styles.titleBarActions)}>{children}</div>
        )}
      </div>
    </header>
  );
}
