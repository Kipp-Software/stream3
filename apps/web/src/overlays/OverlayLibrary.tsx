import { useLocalAction } from "../ui/useLocalAction";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import {
  Pin,
  PinOff,
  PanelsTopLeft,
  Plus,
  GripVertical,
  Settings,
  Archive,
  Trash2,
  LayoutTemplate,
} from "lucide-react";
import {
  starterOverlayName,
  type ApiAction,
  type BuiltInOverlayTemplate,
  type Snapshot,
} from "@stream3/contracts";
import { isSavedTemplate } from "./overlay-templates";
import { workspaceStyles as shellStyles } from "../ui/workspace.styles";
import { NavigationButton } from "../ui/NavigationButton";
import { Button, IconButton } from "../ui/Button";
import { Select } from "../ui/Select";
import { focusStyles } from "../ui/focus.styles";
import { useOverlayOrder } from "./useOverlayOrder";
import { overlayRow } from "../ui/markers.stylex";
import { colors, space } from "../ui/tokens.stylex";

const pageSize = 50;
const libraryViews = [
  {
    value: "active",
    label: "All designs",
    icon: <PanelsTopLeft size={16} />,
  },
  {
    value: "templates",
    label: "Templates",
    icon: <LayoutTemplate size={16} />,
  },
  {
    value: "archived",
    label: "Archive",
    icon: <Archive size={16} />,
  },
  { value: "trash", label: "Trash", icon: <Trash2 size={16} /> },
];

export function OverlayLibrary({
  collapsed,
  state,
  busy,
  online,
  libraryView,
  setLibraryView,
  openOverlay,
  action,
  onCreate,
  onManage,
  onFilterOpenChange,
}: {
  collapsed: boolean;
  state: Pick<Snapshot, "overlay" | "overlays">;
  busy: boolean;
  online: boolean;
  libraryView: string;
  setLibraryView: (view: string) => void;
  openOverlay: (id: string) => Promise<void>;
  action: ApiAction;
  onCreate: (template: BuiltInOverlayTemplate) => void;
  onManage: (id: string) => Promise<void>;
  onFilterOpenChange?: (open: boolean) => void;
}) {
  useEffect(() => () => onFilterOpenChange?.(false), [onFilterOpenChange]);
  const { run: pinAction, pending: pinning } = useLocalAction(action);
  const [limit, setLimit] = useState(pageSize);
  const listRef = useRef<HTMLElement>(null);
  const firstAdded = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (listRef.current) listRef.current.scrollTop = 0;
  }, [libraryView]);
  useLayoutEffect(() => {
    const button = firstAdded.current;
    if (limit === pageSize || !button) return;
    (button.disabled ? listRef.current : button)?.focus({
      preventScroll: true,
    });
    button.scrollIntoView({ block: "start" });
  }, [limit]);
  const opening = useRef(false);
  async function openResult(id: string) {
    if (busy || !online || opening.current) return;
    opening.current = true;
    try {
      await openOverlay(id);
    } finally {
      opening.current = false;
    }
  }
  const order = useOverlayOrder(
    state.overlays.map((overlay) => overlay.id),
    busy || !online,
    action,
    `${collapsed}:${libraryView}`,
  );
  const templates = libraryView === "templates";
  const matches = state.overlays.filter((overlay) =>
    libraryView === "trash"
      ? overlay.trashed
      : libraryView === "archived"
        ? overlay.archived && !overlay.trashed
        : templates
          ? isSavedTemplate(overlay)
          : !overlay.archived && !overlay.trashed,
  );

  return (
    <div {...stylex.props(styles.root)}>
      <output {...stylex.props(styles.srOnly)}>{order.announcement}</output>
      <NavigationButton
        collapsed={collapsed}
        label="New overlay"
        icon={<Plus size={16} />}
        disabled={busy || !online}
        onClick={() => onCreate("blank")}
      />
      <div {...stylex.props(shellStyles.sidebarLibrary, styles.library)}>
        <Select
          xstyle={styles.filter}
          aria-label="Overlay library view"
          value={libraryView}
          onOpenChange={(open) => {
            if (open) onFilterOpenChange?.(true);
          }}
          onOpenChangeComplete={(open) => {
            if (!open) onFilterOpenChange?.(false);
          }}
          onValueChange={(view) => {
            setLibraryView(view);
            setLimit(pageSize);
          }}
          iconOnly={collapsed}
          options={libraryViews}
          title={libraryViews.find((view) => view.value === libraryView)?.label}
        />
        <section
          data-overlay-list
          ref={listRef}
          aria-label="Overlay library"
          tabIndex={-1}
          {...stylex.props(
            styles.list,
            focusStyles.visible,
            collapsed && styles.collapsedList,
          )}
        >
          {templates && (
            <NavigationButton
              collapsed={collapsed}
              label={starterOverlayName}
              detail="Built-in"
              title={`Create from the ${starterOverlayName} template`}
              icon={<LayoutTemplate size={16} />}
              aria-haspopup="dialog"
              disabled={busy || !online}
              onClick={() => onCreate("starter")}
            />
          )}
          {matches.slice(0, limit).map((overlay, index) => (
            <div
              data-overlay-row={overlay.id}
              {...stylex.props(
                overlayRow,
                shellStyles.row,
                styles.row,
                !!order.dragging && styles.moving,
                styles.offset(order.offset(overlay.id)),
                order.dragging === overlay.id && styles.dragging,
              )}
              key={overlay.id}
            >
              <div {...stylex.props(shellStyles.fill)}>
                <NavigationButton
                  ref={index === limit - pageSize ? firstAdded : undefined}
                  collapsed={collapsed}
                  selected={state.overlay.id === overlay.id}
                  disabled={busy || !online}
                  onClick={() => void openResult(overlay.id)}
                  label={overlay.name}
                  icon={
                    <span
                      {...stylex.props(
                        styles.overlayIcon,
                        collapsed && styles.steadyIcon,
                      )}
                    >
                      {overlay.pinned ? (
                        <Pin size={16} />
                      ) : (
                        <PanelsTopLeft size={16} />
                      )}
                    </span>
                  }
                  aria-description={
                    overlay.pinned ? "Pinned overlay" : undefined
                  }
                  xstyle={[
                    shellStyles.fill,
                    styles.name,
                    collapsed && styles.collapsedName,
                  ]}
                />
              </div>
              <div
                inert={collapsed}
                {...stylex.props(
                  styles.actions,
                  styles.handleSlot,
                  collapsed && styles.hiddenActions,
                )}
              >
                <Button
                  variant="quiet"
                  size="icon"
                  xstyle={[styles.action, styles.handle]}
                  aria-label={`Reorder ${overlay.name}`}
                  title="Drag to reorder. Space picks up; arrows move; Enter drops."
                  {...order.handle(overlay.id)}
                >
                  <GripVertical size={14} />
                </Button>
              </div>
              <div
                inert={collapsed}
                {...stylex.props(
                  styles.actions,
                  collapsed && styles.hiddenActions,
                )}
              >
                <IconButton
                  variant="quiet"
                  xstyle={styles.action}
                  label={`${overlay.pinned ? "Unpin" : "Pin"} ${overlay.name}`}
                  title={overlay.pinned ? "Unpin overlay" : "Pin overlay"}
                  disabled={
                    busy ||
                    !online ||
                    !!pinning ||
                    overlay.trashed ||
                    overlay.archived
                  }
                  onClick={() =>
                    void pinAction(`Pin ${overlay.id}`, "/api/overlay/pin", {
                      id: overlay.id,
                      pinned: !overlay.pinned,
                    })
                  }
                >
                  {overlay.pinned ? <PinOff size={14} /> : <Pin size={14} />}
                </IconButton>
                <IconButton
                  variant="quiet"
                  xstyle={styles.action}
                  label={`Manage ${overlay.name}`}
                  title="Manage overlay"
                  disabled={busy || !online}
                  onClick={() => void onManage(overlay.id)}
                >
                  <Settings size={14} />
                </IconButton>
              </div>
            </div>
          ))}
        </section>
        {!templates && !matches.length && !collapsed && (
          <p {...stylex.props(shellStyles.hint)}>No overlays in this view.</p>
        )}
        {matches.length > limit && (
          <NavigationButton
            collapsed={collapsed}
            label={`Show more (${Math.min(limit, matches.length)} of ${matches.length})`}
            icon={<Plus size={16} />}
            onClick={() => setLimit((value) => value + pageSize)}
          />
        )}
      </div>
    </div>
  );
}

const styles = stylex.create({
  steadyIcon: { opacity: 1 },
  collapsedName: { paddingRight: space.md },
  hiddenActions: { opacity: 0, pointerEvents: "none" },
  offset: (y: number) => ({ transform: `translateY(${y}px)` }),
  srOnly: {
    position: "absolute",
    width: 1,
    height: 1,
    overflow: "hidden",
    clipPath: "inset(50%)",
  },
  row: { position: "relative" },
  moving: {
    transitionProperty: "transform",
    transitionDuration: {
      default: "160ms",
      "@media (prefers-reduced-motion: reduce)": "0ms",
    },
  },
  dragging: { opacity: 0.55, zIndex: 2, backgroundColor: colors["--hover"] },
  name: {
    paddingRight: {
      default: space.md,
      [stylex.when.ancestor(":hover", overlayRow)]: 62,
      [stylex.when.ancestor(":focus-within", overlayRow)]: 62,
      "@media (hover: none)": 62,
    },
    transitionProperty: "padding-right",
    transitionDuration: {
      default: "180ms",
      "@media (prefers-reduced-motion: reduce)": "0ms",
    },
    transitionTimingFunction: "ease-out",
  },
  overlayIcon: {
    display: "flex",
    opacity: {
      default: 1,
      [stylex.when.ancestor(":hover", overlayRow)]: 0,
      [stylex.when.ancestor(":focus-within", overlayRow)]: 0,
      "@media (hover: none)": 0,
    },
    transitionProperty: "opacity",
    transitionDuration: {
      default: "180ms",
      "@media (prefers-reduced-motion: reduce)": "0ms",
    },
  },
  handleSlot: { left: 8, right: "auto", width: 24, transform: "none" },
  actions: {
    display: "flex",
    position: "absolute",
    right: 6,
    width: 48,
    opacity: {
      default: 0,
      [stylex.when.ancestor(":hover", overlayRow)]: 1,
      [stylex.when.ancestor(":focus-within", overlayRow)]: 1,
      "@media (hover: none)": 1,
    },
    pointerEvents: {
      default: "none",
      [stylex.when.ancestor(":hover", overlayRow)]: "auto",
      [stylex.when.ancestor(":focus-within", overlayRow)]: "auto",
      "@media (hover: none)": "auto",
    },
    transform: {
      default: "translateX(6px)",
      [stylex.when.ancestor(":hover", overlayRow)]: "translateX(0)",
      [stylex.when.ancestor(":focus-within", overlayRow)]: "translateX(0)",
      "@media (hover: none)": "translateX(0)",
    },
    transitionProperty: "opacity, transform",
    transitionDuration: {
      default: "180ms",
      "@media (prefers-reduced-motion: reduce)": "0ms",
    },
    transitionTimingFunction: "ease-out",
  },
  action: { width: 24, height: 28, paddingBlock: 0, paddingInline: 0 },
  handle: { touchAction: "none", cursor: "grab" },

  root: {
    display: "flex",
    flexDirection: "column",
    flex: 1,
    minHeight: 0,
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors["--line"],
    paddingTop: space.md,
  },
  library: {
    display: "flex",
    flexDirection: "column",
    flex: 1,
    minHeight: 0,
  },
  filter: {
    flexShrink: 0,
    marginBlock: `calc(${space.xs} / 2)`,
    width: "100%",
    paddingInline: space.md,
    minHeight: 36,
  },
  list: {
    flex: 1,
    minHeight: 0,
    overflowY: "auto",
    overflowX: "hidden",
    paddingBottom: space.md,
  },
  collapsedList: { scrollbarWidth: "none" },
});
