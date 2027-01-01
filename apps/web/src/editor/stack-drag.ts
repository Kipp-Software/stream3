import { selectionLayers, type Overlay } from "@stream3/contracts";
import type { StackDrop } from "./group-actions";

export type StackSlot = {
  id: string;
  parent?: string;
  top: number;
  left: number;
  height: number;
};

/** Resolve against the measured starting layout, never the sliding preview rows. */
export function stackDropAt(
  overlay: Overlay,
  ids: readonly string[],
  slots: readonly StackSlot[],
  x: number,
  y: number,
): StackDrop | undefined {
  const slot = slots.find((s) => y >= s.top && y < s.top + s.height + 2);
  if (!slot) return;
  const moving = new Set(selectionLayers(overlay, ids).map((l) => l.id));
  if (ids.includes(slot.id) || moving.has(slot.id)) return;
  const movingGroup = ids.some((id) =>
    overlay.groups?.some((g) => g.id === id),
  );
  const fraction = (y - slot.top) / slot.height;
  const group = overlay.groups?.some((g) => g.id === slot.id);
  if (group && !movingGroup && fraction > 0.25 && fraction < 0.75)
    return { targetId: slot.id, edge: "after", groupId: slot.id };
  return {
    targetId: slot.id,
    edge: fraction < 0.5 ? "after" : "before",
    groupId: !movingGroup && x > slot.left + 24 ? slot.parent : undefined,
  };
}
