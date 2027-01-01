import { useState } from "react";
import type { Overlay } from "@stream3/contracts";
import { reconcileSelection, toggleSelection } from "./selection";

export function useEditorSelection(overlay: Overlay | undefined) {
  const [selectedItems, setSelectedItems] = useState<string[]>([]);
  const [previousOverlay, setPreviousOverlay] = useState(overlay);
  if (previousOverlay !== overlay) {
    setPreviousOverlay(overlay);
    setSelectedItems(reconcileSelection(overlay, selectedItems));
  }
  return {
    selectedItems,
    selected: selectedItems.at(-1) ?? "",
    setSelectedItems,
    setSelected: (id: string) => setSelectedItems(id ? [id] : []),
    selectItem: (id: string, additive = false) =>
      setSelectedItems((ids) =>
        additive ? toggleSelection(overlay, ids, id) : id ? [id] : [],
      ),
  };
}
