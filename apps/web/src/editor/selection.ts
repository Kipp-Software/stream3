import { selectionLayers, type Overlay } from "@stream3/contracts";

/** Preserve unchanged selections so host snapshots do not invalidate editor state. */
export function reconcileSelection(
  overlay: Overlay | undefined,
  ids: string[],
): string[] {
  if (!overlay) return ids;
  const valid = ids.filter(
    (id) =>
      overlay.layers.some((layer) => layer.id === id) ||
      overlay.groups?.some((group) => group.id === id),
  );
  return valid.length === ids.length ? ids : valid;
}

export function toggleSelection(
  overlay: Overlay | undefined,
  ids: string[],
  id: string,
): string[] {
  // Selecting a member of a selected group switches to explicit member selection.
  const parent = overlay?.layers.find((layer) => layer.id === id)?.groupId;
  const expanded =
    parent && ids.includes(parent)
      ? ids.flatMap((item) =>
          item === parent
            ? selectionLayers(overlay!, [parent]).map((layer) => layer.id)
            : [item],
        )
      : ids;
  return expanded.includes(id)
    ? expanded.filter((item) => item !== id)
    : [
        ...expanded.filter(
          (item) =>
            !overlay?.layers.some(
              (layer) => layer.id === item && layer.groupId === id,
            ),
        ),
        id,
      ];
}
