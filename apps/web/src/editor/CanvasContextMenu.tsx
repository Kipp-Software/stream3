import type { ReactNode } from "react";
import {
  PointMenu,
  MenuItem,
  MenuCheckboxItem,
  MenuLabel,
  MenuSeparator,
  MenuText,
  MenuShortcut,
  Submenu,
  SubmenuTrigger,
  MenuPopup,
} from "../ui/Menu";
import {
  ArrowDown,
  ArrowUp,
  ChevronsDown,
  ChevronsUp,
  ChevronRight,
  Copy,
  Crosshair,
  Download,
  EyeOff,
  Grid2X2,
  LockKeyhole,
  Play,
  Plus,
  SlidersHorizontal,
  Square,
  Trash2,
  Undo2,
  Redo2,
  UnlockKeyhole,
  Check,
  Magnet,
  FolderPlus,
  FolderMinus,
} from "lucide-react";
import {
  selectionLayers,
  layerLocked,
  layerLimits,
  type Overlay,
} from "@stream3/contracts";
import type { CanvasMenuTarget } from "./edit-commands";
import { layerChoices, type LayerChoice } from "./layer-catalog";

export type CanvasMenuAction =
  | "properties"
  | "duplicate"
  | "delete"
  | "hide"
  | "lock"
  | "front"
  | "back"
  | "forward"
  | "backward"
  | "center"
  | "preview-layer"
  | "undo"
  | "redo"
  | "snap"
  | "grid"
  | "preview"
  | "export"
  | "group"
  | "ungroup";

export function CanvasContextMenu({
  target,
  overlay,
  disabled,
  canUndo,
  canRedo,
  snapping,
  grid,
  playing,
  selection = [],
  onAction,
  onAdd,
  onClose,
}: {
  target: CanvasMenuTarget;
  overlay: Overlay;
  disabled: boolean;
  canUndo: boolean;
  canRedo: boolean;
  snapping: boolean;
  grid: boolean;
  playing: boolean;
  selection?: readonly string[];
  onAction: (action: CanvasMenuAction) => void;
  onAdd: (kind: LayerChoice) => void;
  onClose: () => void;
}) {
  const targetId = target.type === "item" ? target.id : "";
  const layer = overlay.layers.find((item) => item.id === targetId);
  const group = overlay.groups?.find((item) => item.id === targetId);
  const ids = selection.length ? selection : [targetId];
  const members = selectionLayers(overlay, ids);
  const locked = members.some((l) => layerLocked(overlay, l));
  const index = members.length
    ? Math.min(...members.map((l) => overlay.layers.indexOf(l)))
    : -1;
  const lastIndex = members.length
    ? Math.max(...members.map((l) => overlay.layers.indexOf(l)))
    : -1;
  const subject = group ? "group" : members.length > 1 ? "selection" : "layer";
  const item = (
    action: CanvasMenuAction,
    label: string,
    icon: ReactNode,
    unavailable = false,
    shortcut?: string,
    checked?: boolean,
  ) => {
    const content = (
      <>
        {icon}
        <MenuText>{label}</MenuText>
        {shortcut && <MenuShortcut>{shortcut}</MenuShortcut>}
        {checked && <Check size={13} />}
      </>
    );
    return checked === undefined ? (
      <MenuItem
        key={action}
        danger={action === "delete"}
        disabled={unavailable}
        onClick={() => onAction(action)}
      >
        {content}
      </MenuItem>
    ) : (
      <MenuCheckboxItem
        key={action}
        checked={checked}
        closeOnClick
        disabled={unavailable}
        onCheckedChange={() => onAction(action)}
      >
        {content}
      </MenuCheckboxItem>
    );
  };
  const separator = <MenuSeparator />;
  return (
    <PointMenu
      x={target.anchor.clientX}
      y={target.anchor.clientY}
      onClose={onClose}
      label={
        group ? "Group actions" : layer ? "Layer actions" : "Canvas actions"
      }
    >
      <MenuLabel>
        {group?.name ??
          (members.length > 1
            ? `${members.length} selected layers`
            : layer?.name) ??
          "Canvas"}
      </MenuLabel>
      {layer || group ? (
        <>
          {item(
            "properties",
            "Edit properties",
            <SlidersHorizontal size={14} />,
          )}
          {item(
            "duplicate",
            "Duplicate",
            <Copy size={14} />,
            disabled ||
              overlay.layers.length + members.length > layerLimits.count ||
              (overlay.groups?.length ?? 0) +
                ids.filter((id) => overlay.groups?.some((g) => g.id === id))
                  .length >
                layerLimits.groups,
            "⌘/Ctrl D",
          )}
          {(group ||
            (layer &&
              (layer.animation !== "none" || layer.kind === "alert"))) &&
            item("preview-layer", `Replay this ${subject}`, <Play size={14} />)}
          {members.length > 1 &&
            (!group || ids.length > 1) &&
            item(
              "group",
              "Group selection",
              <FolderPlus size={14} />,
              disabled || (overlay.groups?.length ?? 0) >= layerLimits.groups,
              "Shift G",
            )}
          {ids.some((id) => overlay.groups?.some((g) => g.id === id)) &&
            item(
              "ungroup",
              "Ungroup",
              <FolderMinus size={14} />,
              disabled,
              "Shift U",
            )}
          {separator}
          {item(
            "forward",
            "Bring forward",
            <ArrowUp size={14} />,
            disabled || lastIndex === overlay.layers.length - 1,
          )}
          {item(
            "backward",
            "Send backward",
            <ArrowDown size={14} />,
            disabled || index === 0,
          )}
          {item(
            "front",
            "Bring to front",
            <ChevronsUp size={14} />,
            disabled || lastIndex === overlay.layers.length - 1,
          )}
          {item(
            "back",
            "Send to back",
            <ChevronsDown size={14} />,
            disabled || index === 0,
          )}
          {item(
            "center",
            "Center on canvas",
            <Crosshair size={14} />,
            disabled || locked,
          )}
          {separator}
          {item(
            "hide",
            `${(group?.visible ?? layer?.visible) ? "Hide" : "Show"} ${subject}`,
            <EyeOff size={14} />,
            disabled,
          )}
          {item(
            "lock",
            (group?.locked ?? layer?.locked)
              ? "Unlock position"
              : "Lock position",
            (group?.locked ?? layer?.locked) ? (
              <UnlockKeyhole size={14} />
            ) : (
              <LockKeyhole size={14} />
            ),
            disabled ||
              (!!layer?.groupId &&
                !!overlay.groups?.find((g) => g.id === layer.groupId)?.locked),
          )}
          {separator}
          {item(
            "delete",
            `Delete ${subject}`,
            <Trash2 size={14} />,
            disabled || locked,
            "Delete",
          )}
        </>
      ) : (
        <>
          <Submenu>
            <SubmenuTrigger
              disabled={disabled || overlay.layers.length >= layerLimits.count}
            >
              <Plus size={14} />
              <MenuText>Add layer</MenuText>
              <ChevronRight size={13} />
            </SubmenuTrigger>
            <MenuPopup label="Add layer to canvas" side="right" align="start">
              {layerChoices.map(({ kind, label }) => (
                <MenuItem key={kind} onClick={() => onAdd(kind)}>
                  <Plus size={14} />
                  <MenuText>{label}</MenuText>
                </MenuItem>
              ))}
            </MenuPopup>
          </Submenu>
          {separator}
          {item(
            "undo",
            "Undo",
            <Undo2 size={14} />,
            disabled || !canUndo,
            "⌘/Ctrl Z",
          )}
          {item(
            "redo",
            "Redo",
            <Redo2 size={14} />,
            disabled || !canRedo,
            "⌘/Ctrl ⇧ Z",
          )}
          {separator}
          {item(
            "snap",
            "Snapping (canvas & layers)",
            <Magnet size={14} />,
            false,
            "S",
            snapping,
          )}
          {item(
            "grid",
            "Also snap to 20px grid",
            <Grid2X2 size={14} />,
            !snapping,
            undefined,
            snapping && grid,
          )}
          {item(
            "preview",
            playing ? "Stop preview" : "Play animations",
            playing ? <Square size={14} /> : <Play size={14} />,
          )}
          {separator}
          {item("export", "Export overlay", <Download size={14} />)}
        </>
      )}
    </PointMenu>
  );
}
