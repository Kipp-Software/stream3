import { StatusRegion } from "../ui/StatusRegion";
import type { LayerPatch } from "@stream3/contracts";
import { layerRow } from "../ui/markers.stylex";
import { accessibility } from "../ui/accessibility.stylex";
import * as stylex from "@stylexjs/stylex";
import { colors, space, shape, type } from "../ui/tokens.stylex";
import { Section } from "../ui/Section";
import { Keycap } from "../ui/Keycap";
import { EmptyState } from "../ui/EmptyState";
import { Checkbox } from "../ui/Checkbox";
import {
  Menu,
  MenuTrigger,
  MenuPopup,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  MenuDescription,
} from "../ui/Menu";
import { focusInlineInput, Input } from "../ui/Field";
import { Button, IconButton } from "../ui/Button";
import React, {
  useEffectEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  Bell,
  Heart,
  Hash,
  Timer,
  MessageSquare,
  Cat,
  Circle,
  Eye,
  EyeOff,
  Frame,
  Monitor,
  Gauge,
  Image,
  Keyboard,
  Layers,
  LockKeyhole,
  Plus,
  Square,
  Type,
  UnlockKeyhole,
  Folder,
  FolderPlus,
  ChevronRight,
  GripVertical,
  MoreHorizontal,
} from "lucide-react";
import {
  selectionLayers,
  layerLimits,
  stackItems,
  layerVisible,
  layerLocked,
  type Overlay,
  type OverlayLayer,
  type OverlayGroup,
} from "@stream3/contracts";
import { layerChoices, type LayerChoice } from "./layer-catalog";
import {
  moveOverlayItems,
  reorderOverlayItems,
  type StackDrop,
} from "./group-actions";
import { stackDropAt, type StackSlot } from "./stack-drag";

const icons = {
  "obs-source": Monitor,
  text: Type,
  image: Image,
  rect: Square,
  ellipse: Circle,
  frame: Frame,
  progress: Gauge,
  supporters: Heart,
  counter: Hash,
  timer: Timer,
  alert: Bell,
  chat: MessageSquare,
  plugin: Layers,
  "cat-alert": Cat,
};

export function AddLayerMenu({
  disabled,
  onAdd,
}: {
  disabled: boolean;
  onAdd: (kind: LayerChoice) => void;
}) {
  const [open, setOpen] = useState(false);
  if (disabled && open) setOpen(false);
  return (
    <div {...stylex.props(styles.add)}>
      <Menu open={open} onOpenChange={setOpen}>
        <MenuTrigger
          render={<Button variant="quiet" size="icon" />}
          aria-label="Add layer"
          title="Add layer"
          disabled={disabled}
        >
          <Plus size={16} />
        </MenuTrigger>
        <MenuPopup label="Add layer" width={260}>
          <MenuLabel>Add a layer</MenuLabel>
          {layerChoices.map(({ kind, label, description }) => {
            const Icon = icons[kind];
            return (
              <React.Fragment key={kind}>
                {kind === "cat-alert" && (
                  <>
                    <MenuSeparator />
                    <MenuLabel>Preset</MenuLabel>
                  </>
                )}
                <MenuItem label={label} onClick={() => onAdd(kind)}>
                  <Icon size={16} aria-hidden="true" />
                  <span>
                    {label}
                    <MenuDescription>{description}</MenuDescription>
                  </span>
                </MenuItem>
              </React.Fragment>
            );
          })}
        </MenuPopup>
      </Menu>
    </div>
  );
}

type ListDrag = {
  base: Overlay;
  ids: string[];
  x: number;
  y: number;
  active: boolean;
  keyboard: boolean;
  next: Overlay;
  drop?: StackDrop;
  slots: StackSlot[];
};

type RowActions = {
  onSelect: (id: string, additive?: boolean) => void;
  onMenu: (id: string, x: number, y: number) => void;
  onProperties: (id: string) => void;
  editState: (
    id: string,
    group: boolean,
    patch: { visible?: boolean; locked?: boolean },
  ) => void;
  reorderKey: (id: string, key: string) => boolean;
  collapse: (id: string) => void;
  setName: (name: string) => void;
  finishName: (id: string) => void;
  cancelName: () => void;
  rename: (id: string, name: string) => void;
};
const LayerRow = React.memo(function LayerRow({
  id,
  name,
  kind,
  group,
  parent,
  selected,
  checked,
  mixed,
  visible,
  ownVisible,
  locked,
  parentLocked,
  disabled,
  collapsed,
  renaming,
  renameValue,
  count,
  dragSource,
  dropGroup,
  dropEdge,
  actions,
}: {
  id: string;
  name: string;
  kind?: OverlayLayer["kind"];
  group: boolean;
  parent?: string;
  selected: boolean;
  checked: boolean;
  mixed: boolean;
  visible: boolean;
  ownVisible: boolean;
  locked: boolean;
  parentLocked: boolean;
  disabled: boolean;
  collapsed: boolean;
  renaming: boolean;
  renameValue: string;
  count: number;
  dragSource: boolean;
  dropGroup: boolean;
  dropEdge?: "before" | "after";
  actions: () => RowActions;
}) {
  const Icon = group ? Folder : icons[kind!];
  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Delegate row context-menu events while the contained buttons own keyboard actions and focus.
    <li
      data-stack-id={id}
      data-parent={parent}
      {...stylex.props(
        layerRow,
        styles.row,
        selected || mixed ? styles.active : checked && styles.member,
        !!parent && styles.child,
        dragSource && styles.dragSource,
        dropGroup && styles.dropGroup,
        dropEdge &&
          (dropEdge === "after" ? styles.dropAbove : styles.dropBelow),
      )}
      onContextMenu={(e) => {
        e.preventDefault();
        actions().onMenu(id, e.clientX, e.clientY);
      }}
      onKeyDown={(e) => {
        if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
          e.preventDefault();
          e.stopPropagation();
          const rect = e.currentTarget.getBoundingClientRect();
          actions().onMenu(
            id,
            rect.left + rect.width / 2,
            rect.top + rect.height / 2,
          );
        }
      }}
    >
      <IconButton
        type="button"
        variant="quiet"
        xstyle={styles.dragHandle}
        label={`Reorder ${name}`}
        title="Drag to reorder. Space picks up; arrows move; Enter drops."
        disabled={disabled}
        onKeyDown={(e) => {
          if (actions().reorderKey(id, e.key)) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
      >
        <GripVertical size={12} />
      </IconButton>
      <Checkbox
        data-row-action
        aria-label={`Select ${name}`}
        checked={checked}
        indeterminate={mixed}
        onCheckedChange={() => actions().onSelect(id, true)}
      />
      {group && (
        <IconButton
          type="button"
          variant="quiet"
          xstyle={styles.collapse}
          data-row-action
          title={collapsed ? "Expand group" : "Collapse group"}
          label={`${collapsed ? "Expand" : "Collapse"} ${name}`}
          aria-expanded={!collapsed}
          onClick={() => actions().collapse(id)}
        >
          <ChevronRight
            size={12}
            {...stylex.props(!collapsed && styles.expanded)}
          />
        </IconButton>
      )}
      {renaming ? (
        <Input
          size="small"
          data-row-action
          xstyle={styles.nameInput}
          aria-label="Group name"
          ref={focusInlineInput}
          maxLength={120}
          value={renameValue}
          onChange={(e) => actions().setName(e.target.value)}
          onBlur={() => actions().finishName(id)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") {
              actions().cancelName();
            }
          }}
        />
      ) : (
        <Button
          type="button"
          variant="quiet"
          xstyle={[
            styles.select,
            !visible && styles.muted,
            group && styles.groupSelect,
          ]}
          aria-pressed={checked}
          title={name}
          onClick={(e) =>
            actions().onSelect(id, e.shiftKey || e.metaKey || e.ctrlKey)
          }
          onDoubleClick={() => {
            if (group && !disabled) {
              actions().rename(id, name);
            } else actions().onProperties(id);
          }}
        >
          <Icon size={14} aria-hidden="true" {...stylex.props(styles.icon)} />
          {locked && (
            <LockKeyhole
              size={10}
              aria-label="Locked"
              {...stylex.props(styles.icon)}
            />
          )}
          {!visible && (
            <EyeOff
              size={10}
              aria-label="Hidden"
              {...stylex.props(styles.icon)}
            />
          )}
          <span {...stylex.props(styles.name)}>{name}</span>
          {group && <small {...stylex.props(styles.count)}>{count}</small>}
        </Button>
      )}
      <div {...stylex.props(styles.actions)} data-row-action>
        <IconButton
          type="button"
          variant="quiet"
          xstyle={[styles.action, locked && styles.set]}
          disabled={disabled || parentLocked}
          label={`${locked ? "Unlock" : "Lock"} ${name}`}
          title={locked ? "Unlock position" : "Lock position"}
          onClick={() => actions().editState(id, !!group, { locked: !locked })}
        >
          {locked ? <LockKeyhole size={13} /> : <UnlockKeyhole size={13} />}
        </IconButton>
        <IconButton
          type="button"
          variant="quiet"
          xstyle={[styles.action, !visible && styles.set]}
          disabled={disabled}
          label={`${visible ? "Hide" : "Show"} ${name}`}
          title={visible ? "Hide" : "Show"}
          onClick={() =>
            actions().editState(id, !!group, {
              visible: !ownVisible,
            })
          }
        >
          {visible ? <Eye size={14} /> : <EyeOff size={14} />}
        </IconButton>
        <IconButton
          type="button"
          variant="quiet"
          xstyle={styles.action}
          label={`Actions for ${name}`}
          title="More actions"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            actions().onMenu(id, rect.left, rect.bottom);
          }}
        >
          <MoreHorizontal size={14} />
        </IconButton>
      </div>
    </li>
  );
});

export function LayerList({
  overlay,
  inactive = false,
  selected,
  disabled,
  onSelect,
  onEdit,
  onEditGroup,
  onChange,
  onGroup,
  onUngroup,
  onProperties,
  onMenu,
}: {
  overlay: Overlay;
  inactive?: boolean;
  selected: readonly string[];
  disabled: boolean;
  onSelect: (id: string, additive?: boolean) => void;
  onEdit: (id: string, patch: LayerPatch) => void;
  onEditGroup: (id: string, patch: Partial<OverlayGroup>) => void;
  onChange: (overlay: Overlay) => void;
  onGroup: () => void;
  onUngroup: () => void;
  onProperties: (id: string) => void;
  onMenu: (id: string, x: number, y: number) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const drag = useRef<ListDrag | null>(null);
  const [dragView, setDragView] = useState<ListDrag | null>(null);
  const suppressClick = useRef(false);
  const [preview, setPreview] = useState<Overlay | null>(null);
  const [floating, setFloating] = useState<{ x: number; y: number } | null>(
    null,
  );
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [renaming, setRenaming] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const rects = useRef(new Map<string, { top: number; left: number }>());
  const animations = useRef(new Map<string, Animation>());
  const display = preview ?? overlay;
  const selectedLayerIds = new Set(
    selectionLayers(overlay, selected).map((l) => l.id),
  );
  const selectedGroups = selected.filter((id) =>
    overlay.groups?.some((g) => g.id === id),
  );
  const rows = stackItems(display)
    .reverse()
    .flatMap<{
      id: string;
      group?: OverlayGroup;
      layer?: OverlayLayer;
      parent?: string;
    }>((id) => {
      const group = display.groups?.find((g) => g.id === id);
      return group
        ? [
            { id, group, layer: undefined, parent: undefined },
            ...(!collapsed.has(id)
              ? stackItems(display, id)
                  .reverse()
                  .map((child) => ({
                    id: child,
                    layer: display.layers.find((l) => l.id === child)!,
                    parent: id,
                    group: undefined,
                  }))
              : []),
          ]
        : [
            {
              id,
              layer: display.layers.find((l) => l.id === id)!,
              group: undefined,
              parent: undefined,
            },
          ];
    });
  const order = rows.map((r) => `${r.id}@${r.parent ?? ""}`).join(":");
  useLayoutEffect(() => {
    const next = new Map<string, { top: number; left: number }>();
    const reduce = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    root.current
      ?.querySelectorAll<HTMLElement>("[data-stack-id]")
      .forEach((el) => {
        const id = el.dataset.stackId!;
        const position = { top: el.offsetTop, left: el.offsetLeft };
        next.set(id, position);
        const before = rects.current.get(id);
        // Retarget from the currently visible position, including an unfinished slide.
        const transform = new DOMMatrixReadOnly(
          window.getComputedStyle(el).transform,
        );
        animations.current.get(id)?.cancel();
        animations.current.delete(id);
        if (!reduce && before) {
          const dx = before.left + transform.m41 - position.left;
          const dy = before.top + transform.m42 - position.top;
          if (dx || dy)
            animations.current.set(
              id,
              el.animate(
                [
                  { transform: `translate(${dx}px, ${dy}px)` },
                  { transform: "translate(0, 0)" },
                ],
                { duration: 160, easing: "ease-out" },
              ),
            );
        }
      });
    for (const [id, animation] of animations.current)
      if (!next.has(id)) {
        animation.cancel();
        animations.current.delete(id);
      }
    rects.current = next;
  }, [order]);
  useEffect(() => () => animations.current.forEach((a) => a.cancel()), []);
  const finish = (cancel = false) => {
    const d = drag.current;
    if (d?.active) {
      if (!cancel) {
        onChange(d.next);
        if (d.drop?.groupId)
          setCollapsed((existing) => {
            const next = new Set(existing);
            next.delete(d.drop!.groupId!);
            return next;
          });
      }
      setAnnouncement(cancel ? "Move cancelled." : "Stack order updated.");
      suppressClick.current = !d.keyboard;
    }
    drag.current = null;
    setPreview(null);
    setFloating(null);
    setDragView(null);
  };
  const cancelDisabledDrag = useEffectEvent(() => finish(true));
  useEffect(() => {
    if (disabled) cancelDisabledDrag();
  }, [disabled]);
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && drag.current) {
        e.preventDefault();
        e.stopImmediatePropagation();
        finish(true);
      }
    };
    window.addEventListener("keydown", escape, true);
    return () => window.removeEventListener("keydown", escape, true);
  });
  const begin = (id: string, x: number, y: number, keyboard = false) => {
    if (disabled) return;
    const ids = selected.includes(id) ? [...selected] : [id];
    if (!selected.includes(id)) onSelect(id);
    const slots = Array.from(
      root.current?.querySelectorAll<HTMLElement>("[data-stack-id]") ?? [],
      (el) => ({
        id: el.dataset.stackId!,
        parent: el.dataset.parent,
        top: el.offsetTop,
        left: el.offsetLeft,
        height: el.offsetHeight,
      }),
    );
    drag.current = {
      base: overlay,
      ids,
      x,
      y,
      active: keyboard,
      keyboard,
      next: overlay,
      slots,
    };
    if (keyboard) {
      setPreview(overlay);
      setDragView({ ...drag.current! });
      setAnnouncement(
        "Picked up. Use arrow keys to reorder, Enter to drop, Escape to cancel.",
      );
    }
  };
  const handlers: RowActions = {
    onSelect,
    onMenu,
    onProperties,
    setName,
    editState: (id, group, patch) =>
      group ? onEditGroup(id, patch) : onEdit(id, patch),
    reorderKey: (id, key) => {
      if (key === " " || key === "Enter") {
        if (drag.current?.keyboard) finish();
        else begin(id, 0, 0, true);
      } else if (
        drag.current?.keyboard &&
        (key === "ArrowUp" || key === "ArrowDown")
      ) {
        const d = drag.current;
        d.next = reorderOverlayItems(
          d.next,
          d.ids,
          key === "ArrowUp" ? "forward" : "backward",
        );
        setPreview(d.next);
        setDragView({ ...d });
        setAnnouncement("Position updated. Enter to drop.");
      } else return false;
      return true;
    },
    collapse: (id) =>
      setCollapsed((existing) => {
        const next = new Set(existing);
        if (!next.delete(id)) next.add(id);
        return next;
      }),
    rename: (id, value) => {
      setName(value);
      setRenaming(id);
    },
    finishName: (id) => {
      if (name.trim()) onEditGroup(id, { name: name.trim() });
      setRenaming(null);
    },
    cancelName: () => setRenaming(null),
  };
  // Rows depend on visible metadata, while actions always use the latest committed
  // geometry and selection. Never suppress callback changes with a memo comparator.
  const latestActions = useRef(handlers);
  useLayoutEffect(() => {
    latestActions.current = handlers;
  });
  const [rowActions] = useState(() => () => latestActions.current);
  return (
    <div
      {...stylex.props(styles.panel)}
      ref={root}
      onPointerDown={(event) => {
        if (
          event.button !== 0 ||
          disabled ||
          !(event.target instanceof Element)
        )
          return;
        const row = event.target.closest<HTMLElement>("[data-stack-id]");
        if (!row || event.target.closest("input, [data-row-action]")) return;
        // Modifier-click changes selection without starting a move.
        if (event.shiftKey || event.metaKey || event.ctrlKey) return;
        suppressClick.current = false;
        begin(row.dataset.stackId!, event.clientX, event.clientY);
      }}
      onPointerMove={(event) => {
        const d = drag.current;
        if (!d || d.keyboard) return;
        if (
          !d.active &&
          Math.hypot(event.clientX - d.x, event.clientY - d.y) < 5
        )
          return;
        d.active = true;
        if (!event.currentTarget.hasPointerCapture(event.pointerId))
          event.currentTarget.setPointerCapture(event.pointerId);
        setFloating({ x: event.clientX, y: event.clientY });
        const scroll = root.current?.closest<HTMLElement>(".inspector-scroll");
        if (scroll) {
          const rect = scroll.getBoundingClientRect();
          if (event.clientY < rect.top + 36) scroll.scrollTop -= 12;
          if (event.clientY > rect.bottom - 36) scroll.scrollTop += 12;
        }
        const listRect = root.current
          ?.querySelector("[data-stack-list]")
          ?.getBoundingClientRect();
        if (
          !listRect ||
          event.clientX < listRect.left ||
          event.clientX > listRect.right
        )
          return;
        const outsideRect = root.current
          ?.querySelector("[data-stack-root-drop]")
          ?.getBoundingClientRect();
        const drop =
          outsideRect &&
          event.clientY >= outsideRect.top &&
          event.clientY <= outsideRect.bottom
            ? { targetId: "", edge: "before" as const }
            : stackDropAt(
                d.base,
                d.ids,
                d.slots,
                event.clientX - listRect.left,
                event.clientY - listRect.top,
              );
        if (!drop) return;
        if (JSON.stringify(d.drop) === JSON.stringify(drop)) return;
        d.drop = drop;
        d.next = moveOverlayItems(d.base, d.ids, drop);
        setPreview(d.next);
        setDragView({ ...d });
        setAnnouncement(
          drop.groupId ? "Move into group." : "Move in the top-level stack.",
        );
      }}
      onPointerUp={() => finish()}
      onPointerCancel={() => finish(true)}
      onLostPointerCapture={(event) => {
        // A moved child can lose implicit capture while the panel still owns the drag.
        if (
          event.target !== event.currentTarget ||
          event.currentTarget.hasPointerCapture(event.pointerId)
        )
          return;
        if (drag.current && !drag.current.keyboard) finish(true);
      }}
      onClickCapture={(event) => {
        if (suppressClick.current) {
          event.preventDefault();
          event.stopPropagation();
          suppressClick.current = false;
        }
      }}
    >
      <div {...stylex.props(styles.selectionBar)}>
        <span {...stylex.props(styles.grow)}>
          {selectedLayerIds.size
            ? `${selectedLayerIds.size} selected`
            : "Select layers"}
        </span>
        <Button
          type="button"
          variant="quiet"
          size="small"
          title="Group selected layers (Shift+G)"
          disabled={
            disabled ||
            selectedLayerIds.size < 2 ||
            (selected.length === 1 && selectedGroups.length === 1) ||
            (overlay.groups?.length ?? 0) >= layerLimits.groups
          }
          onClick={onGroup}
        >
          <FolderPlus size={14} /> Group
        </Button>
        {selectedGroups.length > 0 && (
          <Button
            type="button"
            variant="quiet"
            size="small"
            title="Ungroup (Shift+U)"
            disabled={disabled}
            onClick={onUngroup}
          >
            Ungroup
          </Button>
        )}
      </div>
      {display.layers.length ? (
        <ul
          data-stack-list
          {...stylex.props(styles.list, floating && styles.dragging)}
          aria-label="Overlay layers"
        >
          {rows.map(({ id, layer, group, parent }) => {
            const item = (group ?? layer)!;
            const members = group
              ? display.layers.filter((l) => l.groupId === id)
              : [];
            const checked = group
              ? selected.includes(id) ||
                members.every((l) => selectedLayerIds.has(l.id))
              : selectedLayerIds.has(id);
            const mixed =
              !!group &&
              !checked &&
              members.some((l) => selectedLayerIds.has(l.id));
            const visible = group
              ? group.visible
              : layerVisible(display, layer!);
            const locked = group ? group.locked : layerLocked(display, layer!);
            return (
              <LayerRow
                key={id}
                id={id}
                name={item.name}
                kind={layer?.kind}
                group={!!group}
                parent={parent}
                selected={selected.includes(id)}
                checked={checked}
                mixed={mixed}
                visible={visible}
                ownVisible={item.visible}
                locked={locked}
                parentLocked={
                  !!parent &&
                  !!display.groups?.find((g) => g.id === parent)?.locked
                }
                disabled={disabled}
                collapsed={collapsed.has(id)}
                renaming={renaming === id}
                renameValue={renaming === id ? name : ""}
                count={members.length}
                dragSource={!!dragView?.active && dragView.ids.includes(id)}
                dropGroup={dragView?.drop?.groupId === id}
                dropEdge={
                  dragView?.drop?.targetId === id &&
                  dragView.drop.groupId !== id
                    ? dragView.drop.edge
                    : undefined
                }
                actions={rowActions}
              />
            );
          })}
          {floating && (
            <li {...stylex.props(styles.rootDrop)} data-stack-root-drop>
              Move outside groups
            </li>
          )}
        </ul>
      ) : (
        <EmptyState
          icon={<Layers size={22} />}
          title={inactive ? "No layers" : "Your canvas starts here"}
        >
          {inactive
            ? "Restore this design to add layers."
            : "Use the + above to add your first layer."}
        </EmptyState>
      )}
      {floating && (
        <div
          {...stylex.props(
            styles.preview,
            styles.position(floating.x + 12, floating.y + 10),
          )}
        >
          <Layers size={14} />
          {dragView?.ids.length === 1
            ? (overlay.groups?.find((g) => g.id === dragView!.ids[0])?.name ??
              overlay.layers.find((l) => l.id === dragView!.ids[0])?.name)
            : `${dragView?.ids.length} items`}
        </div>
      )}
      <StatusRegion
        xstyle={accessibility.visuallyHidden}

        aria-live="polite"
      >
        {announcement}
      </StatusRegion>
      <Section
        title="Keyboard shortcuts"
        icon={<Keyboard size={14} />}
        open={false}
      >
        <dl {...stylex.props(styles.shortcuts)}>
          <div {...stylex.props(styles.shortcut)}>
            <dt>Move</dt>
            <dd {...stylex.props(styles.keys)}>
              <Keycap>↑ ↓ ← →</Keycap>
            </dd>
          </div>
          <div {...stylex.props(styles.shortcut)}>
            <dt>Move 10 px</dt>
            <dd {...stylex.props(styles.keys)}>
              <Keycap>Shift</Keycap> + arrows
            </dd>
          </div>
          <div {...stylex.props(styles.shortcut)}>
            <dt>Group / ungroup</dt>
            <dd {...stylex.props(styles.keys)}>
              <Keycap>Shift G</Keycap> / <Keycap>Shift U</Keycap>
            </dd>
          </div>
          <div {...stylex.props(styles.shortcut)}>
            <dt>Duplicate</dt>
            <dd {...stylex.props(styles.keys)}>
              <Keycap>⌘ / Ctrl</Keycap> <Keycap>D</Keycap>
            </dd>
          </div>
          <div {...stylex.props(styles.shortcut)}>
            <dt>Remove</dt>
            <dd {...stylex.props(styles.keys)}>
              <Keycap>Delete</Keycap>
            </dd>
          </div>
          <div {...stylex.props(styles.shortcut)}>
            <dt>Undo / redo</dt>
            <dd {...stylex.props(styles.keys)}>
              <Keycap>⌘ / Ctrl</Keycap> <Keycap>Z</Keycap> /{" "}
              <Keycap>Shift Z</Keycap>
            </dd>
          </div>
          <div {...stylex.props(styles.shortcut)}>
            <dt>Save</dt>
            <dd {...stylex.props(styles.keys)}>
              <Keycap>⌘ / Ctrl</Keycap> <Keycap>S</Keycap>
            </dd>
          </div>
          <div {...stylex.props(styles.shortcut)}>
            <dt>Toggle snapping</dt>
            <dd {...stylex.props(styles.keys)}>
              <Keycap>S</Keycap>
            </dd>
          </div>
          <div {...stylex.props(styles.shortcut)}>
            <dt>Deselect</dt>
            <dd {...stylex.props(styles.keys)}>
              <Keycap>Esc</Keycap>
            </dd>
          </div>
          <div {...stylex.props(styles.shortcut)}>
            <dt>Bypass snapping</dt>
            <dd {...stylex.props(styles.keys)}>
              <Keycap>Alt</Keycap> + drag
            </dd>
          </div>
          <div {...stylex.props(styles.shortcut)}>
            <dt>Keep aspect ratio</dt>
            <dd {...stylex.props(styles.keys)}>
              <Keycap>Shift</Keycap> + resize
            </dd>
          </div>
        </dl>
      </Section>
    </div>
  );
}

const styles = stylex.create({
  add: { position: "relative", marginLeft: "auto", zIndex: 10 },
  panel: { minWidth: 0, position: "relative" },
  list: {
    position: "relative",
    listStyle: "none",
    marginBlock: 0,
    marginInline: 0,
    paddingBlock: 0,
    paddingInline: 0,
  },
  dragging: { userSelect: "none" },
  row: {
    paddingLeft: 24,
    position: "relative",
    display: "flex",
    alignItems: "center",
    borderRadius: shape.control,
    marginBottom: 2,
    minHeight: 36,
    backgroundColor: {
      default: "transparent",
      ":hover": colors["--hover"],
      ":focus-within": colors["--hover"],
    },
  },
  active: { backgroundColor: colors["--hover"] },
  member: { backgroundColor: colors["--raised"] },
  child: {
    marginLeft: space.xl,
    "::before": {
      content: '""',
      position: "absolute",
      width: 1,
      backgroundColor: colors["--line"],
      left: -6,
      top: -2,
      bottom: -2,
    },
  },
  select: {
    flex: 1,
    minWidth: 0,
    justifyContent: "flex-start",
    textAlign: "left",
    gap: space.md,
    paddingBlock: space.md,
    paddingLeft: space.sm,
    paddingRight: {
      default: 6,
      [stylex.when.ancestor(":hover", layerRow)]: 78,
      [stylex.when.ancestor(":focus-within", layerRow)]: 78,
      "@media (hover: none)": 78,
    },
    transitionProperty: "padding-right",
    transitionDuration: {
      default: "180ms",
      "@media (prefers-reduced-motion: reduce)": "0ms",
    },
    transitionTimingFunction: "ease-out",
    fontSize: type.body,
    color: colors["--text"],
  },
  muted: { color: colors["--muted"] },
  groupSelect: { fontWeight: 500, gap: space.xs, paddingLeft: space.xs },
  icon: { flexShrink: 0, color: colors["--muted"] },
  name: { whiteSpace: "nowrap", textOverflow: "ellipsis", overflow: "hidden" },
  count: { color: colors["--muted"], fontSize: type.caption },
  actions: {
    display: "flex",
    position: "absolute",
    right: 0,
    width: 72,
    opacity: {
      default: 0,
      [stylex.when.ancestor(":hover", layerRow)]: 1,
      [stylex.when.ancestor(":focus-within", layerRow)]: 1,
      "@media (hover: none)": 1,
    },
    pointerEvents: {
      default: "none",
      [stylex.when.ancestor(":hover", layerRow)]: "auto",
      [stylex.when.ancestor(":focus-within", layerRow)]: "auto",
      "@media (hover: none)": "auto",
    },
    transitionProperty: "opacity, transform",
    transitionDuration: {
      default: "180ms",
      "@media (prefers-reduced-motion: reduce)": "0ms",
    },
    transitionTimingFunction: "ease-out",
    transform: {
      default: "translateX(6px)",
      [stylex.when.ancestor(":hover", layerRow)]: "translateX(0)",
      [stylex.when.ancestor(":focus-within", layerRow)]: "translateX(0)",
      "@media (hover: none)": "translateX(0)",
    },
  },
  action: {
    width: 24,
    height: 28,
    paddingBlock: 0,
    paddingInline: 0,
    color: colors["--muted"],
  },
  set: { color: colors["--text"] },
  selectionBar: {
    display: "flex",
    alignItems: "center",
    gap: space.xs,
    minHeight: 30,
    paddingBottom: space.md,
    marginBottom: space.xs,
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors["--line"],
    color: colors["--muted"],
    fontSize: type.caption,
  },
  grow: { flex: 1 },
  dragHandle: {
    position: "absolute",
    left: 0,
    opacity: {
      default: 0,
      [stylex.when.ancestor(":hover", layerRow)]: 1,
      [stylex.when.ancestor(":focus-within", layerRow)]: 1,
      "@media (hover: none)": 1,
    },
    pointerEvents: {
      default: "none",
      [stylex.when.ancestor(":hover", layerRow)]: "auto",
      [stylex.when.ancestor(":focus-within", layerRow)]: "auto",
      "@media (hover: none)": "auto",
    },
    transitionProperty: "opacity, transform",
    transitionDuration: {
      default: "180ms",
      "@media (prefers-reduced-motion: reduce)": "0ms",
    },
    transitionTimingFunction: "ease-out",
    transform: {
      default: "translateX(-6px)",
      [stylex.when.ancestor(":hover", layerRow)]: "translateX(0)",
      [stylex.when.ancestor(":focus-within", layerRow)]: "translateX(0)",
      "@media (hover: none)": "translateX(0)",
    },

    paddingBlock: 0,
    paddingInline: 0,
    width: 24,
    minWidth: 24,
    height: 30,
    color: colors["--muted"],
    cursor: "grab",
    touchAction: "none",
  },
  collapse: {
    paddingBlock: 0,
    paddingInline: 0,
    width: 24,
    height: 28,
    flexShrink: 0,
    color: colors["--muted"],
  },
  expanded: { transform: "rotate(90deg)" },
  nameInput: {
    width: 60,
    minWidth: 0,
    flex: 1,
    fontSize: type.body,
    marginBlock: 3,
    marginInline: 3,
    paddingBlock: space.xs,
    paddingInline: space.xs,
  },
  dragSource: { opacity: 0.4 },
  dropGroup: { boxShadow: `inset 0 0 0 1px ${colors["--accent"]}` },
  dropAbove: {
    "::after": {
      content: '""',
      position: "absolute",
      left: 0,
      right: 0,
      height: 2,
      backgroundColor: colors["--accent"],
      pointerEvents: "none",
      top: -1,
    },
  },
  dropBelow: {
    "::after": {
      content: '""',
      position: "absolute",
      left: 0,
      right: 0,
      height: 2,
      backgroundColor: colors["--accent"],
      pointerEvents: "none",
      bottom: -1,
    },
  },
  rootDrop: {
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: { default: colors["--line"], ":hover": colors["--accent"] },
    borderRadius: shape.control,
    paddingBlock: space.lg,
    paddingInline: space.sm,
    color: colors["--muted"],
    textAlign: "center",
    fontSize: type.caption,
    marginTop: space.xs,
  },
  preview: {
    position: "fixed",
    zIndex: 11000,
    pointerEvents: "none",
    display: "flex",
    alignItems: "center",
    gap: space.md,
    maxWidth: 220,
    paddingBlock: space.md,
    paddingInline: space.lg,
    fontSize: type.body,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors["--line"],
    borderRadius: shape.control,
    backgroundColor: colors["--raised"],
    color: colors["--text"],
    boxShadow: "0 4px 16px #0003",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  position: (left: number, top: number) => ({ left, top }),
  shortcuts: { marginBlock: 0, marginInline: 0 },
  shortcut: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.md,
    marginBlock: space.md,
    fontSize: type.caption,
  },
  keys: { marginBlock: 0, marginInline: 0, textAlign: "right" },
});
