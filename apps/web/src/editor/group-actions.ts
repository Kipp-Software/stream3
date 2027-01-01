import {
  layerLocked,
  layerLimits,
  withinLayerLimits,
  layerVisible,
  selectionLayers,
  selectionBounds,
  stackItems,
  type Overlay,
  type OverlayGroup,
  type LayerBox,
} from "@stream3/contracts";
export type StackDirection = "back" | "backward" | "forward" | "front";

export type StackDrop = {
  targetId: string;
  edge: "before" | "after";
  groupId?: string;
};

export function cleanGroups(overlay: Overlay): Overlay {
  if (!overlay.groups) return overlay;
  return {
    ...overlay,
    groups: overlay.groups.filter((g) =>
      overlay.layers.some((l) => l.groupId === g.id),
    ),
  };
}

/** Move selected units atomically. 'Before'/'after' refer to back-to-front document order. */
export function moveOverlayItems(
  overlay: Overlay,
  ids: readonly string[],
  drop: StackDrop,
): Overlay {
  const moving = selectionLayers(overlay, ids);
  if (!moving.length) return overlay;
  const movingIds = new Set(moving.map((l) => l.id));
  const selectedGroups = new Set(
    (overlay.groups ?? []).filter((g) => ids.includes(g.id)).map((g) => g.id),
  );
  if (
    selectedGroups.has(drop.groupId ?? "") ||
    (drop.groupId && selectedGroups.size)
  )
    return overlay;
  if (movingIds.has(drop.targetId) || selectedGroups.has(drop.targetId))
    return overlay;
  if (drop.groupId && !overlay.groups?.some((g) => g.id === drop.groupId))
    return overlay;
  const layers = overlay.layers.filter((l) => !movingIds.has(l.id));
  let index: number;
  if (drop.groupId) {
    const targetIndex = layers.findIndex(
      (l) => l.id === drop.targetId && l.groupId === drop.groupId,
    );
    const members = layers.flatMap((l, i) =>
      l.groupId === drop.groupId ? [i] : [],
    );
    if (targetIndex >= 0) index = targetIndex + (drop.edge === "after" ? 1 : 0);
    else if (members.length)
      index = drop.edge === "after" ? members.at(-1)! + 1 : members[0];
    else {
      // Moving every member within its own group is a no-op.
      return overlay;
    }
  } else if (!drop.targetId) index = drop.edge === "after" ? layers.length : 0;
  else {
    const target = layers.find(
      (l) => l.id === drop.targetId || l.groupId === drop.targetId,
    );
    if (!target) return overlay;
    const unitId = target.groupId ?? target.id;
    const unit = layers.flatMap((l, i) =>
      (l.groupId ?? l.id) === unitId ? [i] : [],
    );
    index = drop.edge === "after" ? unit.at(-1)! + 1 : unit[0];
  }
  layers.splice(
    index,
    0,
    ...moving.map((l) => {
      if (
        l.groupId === drop.groupId ||
        (l.groupId && selectedGroups.has(l.groupId))
      )
        return l;
      const { groupId: _oldGroup, ...layer } = l;
      return drop.groupId ? { ...layer, groupId: drop.groupId } : layer;
    }),
  );
  const next = cleanGroups({ ...overlay, layers });
  return JSON.stringify(next) === JSON.stringify(overlay) ? overlay : next;
}

export function reorderOverlayItems(
  overlay: Overlay,
  ids: readonly string[],
  direction: StackDirection,
): Overlay {
  const selected = selectionLayers(overlay, ids);
  if (!selected.length) return overlay;
  const parents = ids.map(
    (id) => overlay.layers.find((l) => l.id === id)?.groupId,
  );
  const parent =
    parents[0] && parents.every((id) => id === parents[0])
      ? parents[0]
      : undefined;
  const units = stackItems(overlay, parent);
  const selectedUnits = new Set(
    ids.map((id) =>
      parent ? id : (overlay.layers.find((l) => l.id === id)?.groupId ?? id),
    ),
  );
  const indexes = units.flatMap((id, i) => (selectedUnits.has(id) ? [i] : []));
  if (!indexes.length) return overlay;
  const front = Math.max(...indexes),
    back = Math.min(...indexes);
  const targetIndex =
    direction === "front"
      ? units.length - 1
      : direction === "back"
        ? 0
        : direction === "forward"
          ? front + 1
          : back - 1;
  if (
    targetIndex < 0 ||
    targetIndex >= units.length ||
    selectedUnits.has(units[targetIndex])
  )
    return overlay;
  return moveOverlayItems(overlay, parent ? ids : [...selectedUnits], {
    targetId: units[targetIndex],
    edge: direction === "front" || direction === "forward" ? "after" : "before",
    groupId: parent,
  });
}

export function createOverlayGroup(
  overlay: Overlay,
  ids: readonly string[],
  id: string,
  name = "Group",
): Overlay {
  const members = selectionLayers(overlay, ids);
  if (
    members.length < 2 ||
    (overlay.groups?.length ?? 0) >= layerLimits.groups ||
    overlay.layers.some((l) => l.id === id) ||
    overlay.groups?.some((g) => g.id === id)
  )
    return overlay;
  const memberIds = new Set(members.map((l) => l.id));
  const frontmost = members.at(-1)!;
  const anchor = frontmost.groupId ?? frontmost.id;
  const last = overlay.layers.findLastIndex(
    (l) => (l.groupId ?? l.id) === anchor,
  );
  const index = overlay.layers
    .slice(0, last + 1)
    .filter((l) => !memberIds.has(l.id)).length;
  const layers = overlay.layers.filter((l) => !memberIds.has(l.id));
  layers.splice(
    index,
    0,
    ...members.map((l) => ({
      ...l,
      groupId: id,
      visible: layerVisible(overlay, l),
      ...(layerLocked(overlay, l) ? { locked: true } : {}),
    })),
  );
  return cleanGroups({
    ...overlay,
    layers,
    groups: [
      ...(overlay.groups ?? []),
      { id, name, visible: true, locked: false },
    ],
  });
}

export function ungroupOverlay(
  overlay: Overlay,
  ids: readonly string[],
): Overlay {
  const groupIds = new Set(
    ids.filter((id) => overlay.groups?.some((g) => g.id === id)),
  );
  if (!groupIds.size) return overlay;
  return cleanGroups({
    ...overlay,
    layers: overlay.layers.map((l) => {
      if (!l.groupId || !groupIds.has(l.groupId)) return l;
      const { groupId: _group, ...layer } = l;
      return {
        ...layer,
        visible: layerVisible(overlay, l),
        ...(layerLocked(overlay, l) ? { locked: true } : {}),
      };
    }),
  });
}

export function editOverlayGroup(
  overlay: Overlay,
  id: string,
  patch: Partial<Pick<OverlayGroup, "name" | "visible" | "locked">>,
): Overlay {
  if (
    patch.name !== undefined &&
    (!patch.name.trim() || patch.name.length > 120)
  )
    return overlay;
  return {
    ...overlay,
    groups: overlay.groups?.map((g) => (g.id === id ? { ...g, ...patch } : g)),
  };
}

export function removeOverlayItems(
  overlay: Overlay,
  ids: readonly string[],
): Overlay {
  const members = selectionLayers(overlay, ids);
  if (!members.length || members.some((l) => layerLocked(overlay, l)))
    return overlay;
  const removed = new Set(members.map((l) => l.id));
  return cleanGroups({
    ...overlay,
    layers: overlay.layers.filter((l) => !removed.has(l.id)),
  });
}

/** Transform geometry from a gesture snapshot; preserve relative positions and all content. */
export function transformOverlayItems(
  overlay: Overlay,
  ids: readonly string[],
  box: LayerBox,
): Overlay {
  const members = selectionLayers(overlay, ids);
  const before = selectionBounds(members);
  if (!before || members.some((l) => layerLocked(overlay, l))) return overlay;
  const sx = box.width / before.width,
    sy = box.height / before.height;
  const updates = new Map(
    members.map((l) => [
      l.id,
      {
        ...l,
        x: box.x + (l.x - before.x) * sx,
        y: box.y + (l.y - before.y) * sy,
        width: l.width * sx,
        height: l.height * sy,
      },
    ]),
  );
  // Reject the whole transform instead of distorting individual members at document limits.
  if (
    [...updates.values()].some((l) =>
      (["x", "y", "width", "height"] as const).some(
        (key) => !withinLayerLimits(key, l[key]),
      ),
    )
  )
    return overlay;
  return {
    ...overlay,
    layers: overlay.layers.map((l) => updates.get(l.id) ?? l),
  };
}

export function duplicateOverlayItems(
  overlay: Overlay,
  ids: readonly string[],
  newId: () => string,
): { overlay: Overlay; ids: string[] } {
  const members = selectionLayers(overlay, ids);
  const groups = (overlay.groups ?? []).filter((g) => ids.includes(g.id));
  if (
    !members.length ||
    overlay.layers.length + members.length > layerLimits.count ||
    (overlay.groups?.length ?? 0) + groups.length > layerLimits.groups
  )
    return { overlay, ids: [...ids] };
  const groupCopies = new Map(
    groups.map((g) => [
      g.id,
      { ...g, id: newId(), name: `${g.name.slice(0, 110)} copy` },
    ]),
  );
  const dx = Math.min(20, ...members.map((l) => layerLimits.x.max - l.x)),
    dy = Math.min(20, ...members.map((l) => layerLimits.y.max - l.y));
  const copies = members.map((l) => {
    const { groupId, ...layer } = l;
    return {
      ...layer,
      id: newId(),
      name: `${l.name.slice(0, 110)} copy`,
      x: l.x + dx,
      y: l.y + dy,
      visible: groupCopies.has(groupId ?? "")
        ? l.visible
        : layerVisible(overlay, l),
      ...(layerLocked(overlay, l) && !groupCopies.has(groupId ?? "")
        ? { locked: true }
        : {}),
      ...(groupId && groupCopies.has(groupId)
        ? { groupId: groupCopies.get(groupId)!.id }
        : {}),
    };
  });
  const copiedIds = copies
    .filter((l) => !l.groupId)
    .map((l) => l.id)
    .concat([...groupCopies.values()].map((g) => g.id));
  return {
    overlay: {
      ...overlay,
      layers: [...overlay.layers, ...copies],
      ...(overlay.groups || groupCopies.size
        ? { groups: [...(overlay.groups ?? []), ...groupCopies.values()] }
        : {}),
    },
    ids: copiedIds,
  };
}
