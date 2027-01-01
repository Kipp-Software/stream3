import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import * as stylex from "@stylexjs/stylex";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { IconButton } from "../ui/Button";
import { workspaceStyles as styles } from "../ui/workspace.styles";

export function WorkspaceSidebar({
  expanded,
  onToggle,
  children,
}: {
  expanded: boolean;
  onToggle: () => void;
  children: (
    collapsed: boolean,
    onPopupOpenChange: (open: boolean) => void,
  ) => ReactNode;
}) {
  const [preview, setPreview] = useState<"closed" | "open" | "dismissed">(
    "closed",
  );
  const sidebarRef = useRef<HTMLElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const pointerPosition = useRef<{ x: number; y: number } | null>(null);
  const popupActive = useRef(false);
  const [popupOpen, setPopupOpen] = useState(false);
  useEffect(() => {
    if (!popupOpen) return;
    const document = sidebarRef.current!.ownerDocument;
    const trackPointer = (event: PointerEvent) => {
      pointerPosition.current =
        event.pointerType === "touch"
          ? null
          : { x: event.clientX, y: event.clientY };
    };
    // Outside dismissal does not bubble through the sidebar or the menu portal.
    document.addEventListener("pointermove", trackPointer, true);
    document.addEventListener("pointerdown", trackPointer, true);
    return () => {
      document.removeEventListener("pointermove", trackPointer, true);
      document.removeEventListener("pointerdown", trackPointer, true);
    };
  }, [popupOpen]);
  useLayoutEffect(() => {
    const wasOpen = popupActive.current;
    popupActive.current = popupOpen;
    if (wasOpen && !popupOpen) {
      const point = pointerPosition.current;
      const bounds = sidebarRef.current?.getBoundingClientRect();
      const inside =
        point &&
        bounds &&
        point.x >= bounds.left &&
        point.x < bounds.right &&
        point.y >= bounds.top &&
        point.y < bounds.bottom;
      setPreview(inside ? "open" : "dismissed");
    }
  }, [popupOpen]);
  if (expanded && preview !== "closed") setPreview("closed");
  const visible = expanded || popupOpen || preview === "open";
  useLayoutEffect(() => {
    if (expanded) return;
    if (visible) return;
    const sidebar = sidebarRef.current;
    const focused = sidebar?.ownerDocument.activeElement;
    if (focused && sidebar?.contains(focused) && focused.closest("[inert]")) {
      toggleRef.current?.focus();
    }
  }, [expanded, visible]);
  const label = expanded ? "Collapse sidebar" : "Expand sidebar";
  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- The sidebar delegates hover and focus dismissal for its interactive descendants; it is not itself a button.
    <aside
      ref={sidebarRef}
      aria-label="Workspace navigation"
      data-sidebar-collapsed={!visible || undefined}
      onPointerEnter={(event) => {
        if (!event.currentTarget.contains(event.target as Node)) return;
        pointerPosition.current =
          event.pointerType === "touch"
            ? null
            : { x: event.clientX, y: event.clientY };
        if (!expanded && event.pointerType !== "touch") setPreview("open");
      }}
      onPointerLeave={(event) => {
        if (event.currentTarget.contains(event.target as Node)) {
          pointerPosition.current =
            event.pointerType === "touch"
              ? null
              : { x: event.clientX, y: event.clientY };
          if (popupActive.current) return;
          setPreview((current) =>
            current === "dismissed" ? current : "closed",
          );
        }
      }}
      onClick={(event) => {
        if (
          !expanded &&
          !popupActive.current &&
          event.currentTarget.contains(event.target as Node)
        )
          setPreview("dismissed");
      }}
      onFocusCapture={(event) => {
        // React portal events also reach this handler; only the rail owns preview focus.
        if (
          expanded ||
          popupActive.current ||
          !event.currentTarget.contains(event.target)
        )
          return;
        if (event.target.closest("[inert]")) {
          toggleRef.current?.focus();
          return;
        }
        if (
          preview !== "dismissed" &&
          event.target !== toggleRef.current &&
          event.target.matches(":focus-visible")
        )
          setPreview("open");
      }}
      onBlur={(event) => {
        if (
          !popupActive.current &&
          event.currentTarget.contains(event.target) &&
          !event.currentTarget.contains(event.relatedTarget)
        )
          setPreview((current) =>
            current === "dismissed" ? current : "closed",
          );
      }}
      onKeyDownCapture={(event) => {
        pointerPosition.current = null;
        if (
          !expanded &&
          event.key === "Tab" &&
          event.currentTarget.contains(event.target as Node)
        )
          setPreview("open");
      }}
      onKeyDown={(event) => {
        if (
          !expanded &&
          !popupActive.current &&
          preview === "open" &&
          event.key === "Escape" &&
          !event.defaultPrevented &&
          event.currentTarget.contains(event.target as Node)
        ) {
          event.preventDefault();
          setPreview("dismissed");
          toggleRef.current?.focus();
        }
      }}
      {...stylex.props(styles.sidebar, !visible && styles.sidebarCollapsed)}
    >
      <IconButton
        ref={toggleRef}
        label={label}
        aria-expanded={expanded}
        onClick={() => {
          setPreview("dismissed");
          onToggle();
        }}
        xstyle={styles.sidebarToggle}
      >
        {expanded ? <ChevronLeft size={14} /> : <ChevronRight size={14} />}
      </IconButton>
      <div {...stylex.props(styles.sidebarClip)}>
        {children(!visible, setPopupOpen)}
      </div>
    </aside>
  );
}
