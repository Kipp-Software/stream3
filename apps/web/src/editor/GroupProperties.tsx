import * as stylex from "@stylexjs/stylex";
import { Section } from "../ui/Section";
import { NumberField } from "../ui/NumberField";
import { Toggle } from "../ui/Toggle";
import { ActionGroup } from "../ui/ActionGroup";
import { colors, space, type } from "../ui/tokens.stylex";
import { compactControls } from "../ui/density";
import { Text } from "../ui/Text";
import { Button } from "../ui/Button";
import { Input } from "../ui/Field";
import {
  Folder,
  Eye,
  EyeOff,
  LockKeyhole,
  UnlockKeyhole,
  Copy,
  Trash2,
  ArrowUp,
  ArrowDown,
  ChevronsUp,
  ChevronsDown,
} from "lucide-react";
import {
  selectionLayers,
  layerLimits,
  selectionBounds,
  layerLocked,
  type Overlay,
} from "@stream3/contracts";
import { transformOverlayItems, type editOverlayGroup } from "./group-actions";
import type { StackDirection } from "./group-actions";

export function GroupProperties({
  overlay,
  ids,
  disabled,
  onChange,
  onEditGroup,
  onGroup,
  onUngroup,
  onDuplicate,
  onRemove,
  onReorder,
}: {
  overlay: Overlay;
  ids: readonly string[];
  disabled: boolean;
  onChange: (overlay: Overlay) => void;
  onEditGroup: (
    id: string,
    patch: Parameters<typeof editOverlayGroup>[2],
  ) => void;
  onGroup: () => void;
  onUngroup: () => void;
  onDuplicate: () => void;
  onRemove: () => void;
  onReorder: (direction: StackDirection) => void;
}) {
  const group =
    ids.length === 1 ? overlay.groups?.find((g) => g.id === ids[0]) : undefined;
  const members = selectionLayers(overlay, ids);
  const box = selectionBounds(members);
  const locked = members.some((l) => layerLocked(overlay, l));
  if (!box)
    return (
      <Text as="p" tone="muted">
        Select layers to edit together.
      </Text>
    );
  return (
    <div {...stylex.props(compactControls, styles.root)}>
      <div {...stylex.props(styles.title)}>
        <Folder size={16} {...stylex.props(styles.icon)} />
        {group ? (
          <Input
            aria-label="Group name"
            xstyle={styles.name}
            maxLength={120}
            value={group.name}
            disabled={disabled}
            onChange={(e) => onEditGroup(group.id, { name: e.target.value })}
          />
        ) : (
          <strong>{members.length} selected layers</strong>
        )}
      </div>
      <Text as="p" tone="muted" size="small">
        {group
          ? `${members.length} layers | Move and resize together.`
          : "Move and resize this selection together."}
      </Text>
      {group && (
        <ActionGroup>
          <Toggle
            size="small"
            disabled={disabled}
            pressed={!group.visible}
            onPressedChange={(hidden) =>
              onEditGroup(group.id, { visible: !hidden })
            }
          >
            {group.visible ? <Eye size={14} /> : <EyeOff size={14} />}
            {group.visible ? "Visible" : "Hidden"}
          </Toggle>
          <Toggle
            size="small"
            disabled={disabled}
            pressed={group.locked}
            onPressedChange={(locked) => onEditGroup(group.id, { locked })}
          >
            {group.locked ? (
              <LockKeyhole size={14} />
            ) : (
              <UnlockKeyhole size={14} />
            )}
            {group.locked ? "Locked" : "Unlocked"}
          </Toggle>
        </ActionGroup>
      )}
      <Section title="Position & size">
        <div {...stylex.props(styles.numbers)}>
          {(["x", "y", "width", "height"] as const).map((key) => (
            <NumberField
              key={key}
              label={{ x: "X", y: "Y", width: "W", height: "H" }[key]}
              name={`Selection ${key}`}
              value={Math.round(box[key] * 100) / 100}
              disabled={disabled || locked}
              min={key === "x" ? -1920 : key === "y" ? -1080 : 1}
              max={key === "y" || key === "height" ? 2160 : 3840}
              change={(value) =>
                onChange(
                  transformOverlayItems(overlay, ids, { ...box, [key]: value }),
                )
              }
            />
          ))}
        </div>
        {locked && (
          <Text as="p" tone="muted" size="small">
            Unlock the group and its layers to move, resize, or delete.
          </Text>
        )}
        <Button
          size="small"
          type="button"
          disabled={disabled || locked}
          onClick={() =>
            onChange(
              transformOverlayItems(overlay, ids, {
                ...box,
                x: (overlay.width - box.width) / 2,
                y: (overlay.height - box.height) / 2,
              }),
            )
          }
        >
          Center on canvas
        </Button>
      </Section>
      <Section title="Arrange">
        <ActionGroup>
          {(
            [
              ["front", "Front", ChevronsUp],
              ["forward", "Forward", ArrowUp],
              ["backward", "Backward", ArrowDown],
              ["back", "Back", ChevronsDown],
            ] as const
          ).map(([action, label, Icon]) => (
            <Button
              size="small"
              type="button"
              key={action}
              disabled={disabled}
              onClick={() => onReorder(action)}
            >
              <Icon size={14} />
              {label}
            </Button>
          ))}
        </ActionGroup>
      </Section>
      <Section title={group ? "Group" : "Selection"}>
        <ActionGroup>
          {!group && (
            <Button
              size="small"
              type="button"
              disabled={
                disabled ||
                members.length < 2 ||
                (overlay.groups?.length ?? 0) >= layerLimits.groups
              }
              onClick={onGroup}
            >
              <Folder size={14} />
              Group
            </Button>
          )}
          {ids.some((id) => overlay.groups?.some((g) => g.id === id)) && (
            <Button
              size="small"
              type="button"
              disabled={disabled}
              onClick={onUngroup}
            >
              Ungroup
            </Button>
          )}
          <Button
            size="small"
            type="button"
            disabled={
              disabled ||
              overlay.layers.length + members.length > layerLimits.count
            }
            onClick={onDuplicate}
          >
            <Copy size={14} />
            Duplicate
          </Button>
          <Button
            size="small"
            type="button"
            disabled={disabled || locked}
            onClick={onRemove}
          >
            <Trash2 size={14} />
            Delete
          </Button>
        </ActionGroup>
        <Text as="p" tone="muted" size="small">
          {group
            ? "Ungroup keeps every layer in place. Group visibility and locks preserve individual layer settings."
            : "Shift-click on the canvas or use the Layers checkboxes to change your selection."}
        </Text>
      </Section>
    </div>
  );
}

const styles = stylex.create({
  root: {
    display: "flex",
    flexDirection: "column",
    gap: space.md,
    fontSize: type.label,
  },
  title: { display: "flex", alignItems: "center", gap: space.md },
  icon: { color: colors["--muted"], flexShrink: 0 },
  name: { width: "100%", minWidth: 0, fontWeight: 500 },
  numbers: {
    display: "grid",
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    gap: space.xs,
  },
});
