import {
  useEffect,
  useEffectEvent,
  type Dispatch,
  type SetStateAction,
} from "react";
import {
  selectionBounds,
  type Overlay,
  type OverlayLayer,
} from "@stream3/contracts";
import { hasOpenDialog } from "../ui/Dialog";
import { editableTarget } from "./model";
import { transformOverlayItems } from "./group-actions";

type Options = {
  page: string;
  editingDisabled: boolean;
  current: Overlay | undefined;
  selection: OverlayLayer[];
  selectedItems: string[];
  selectionLocked: boolean;
  save: () => Promise<boolean>;
  groupSelection: () => void;
  ungroupSelection: () => void;
  undo: (redo?: boolean) => void;
  duplicate: () => void;
  remove: () => void;
  setSelected: (id: string) => void;
  setPlaying: Dispatch<SetStateAction<boolean>>;
  setSnapping: Dispatch<SetStateAction<boolean>>;
  commit: (overlay: Overlay) => void;
};
export function useEditorKeyboard({
  page,
  editingDisabled,
  current,
  selection,
  selectedItems,
  selectionLocked,
  save,
  groupSelection,
  ungroupSelection,
  undo,
  duplicate,
  remove,
  setSelected,
  setPlaying,
  setSnapping,
  commit,
}: Options) {
  const handler = useEffectEvent((e: KeyboardEvent) => {
    if (
      e.defaultPrevented ||
      page !== "studio" ||
      editingDisabled ||
      !current ||
      hasOpenDialog()
    )
      return;
    const modifier = e.metaKey || e.ctrlKey;
    if (modifier && e.key.toLowerCase() === "s") {
      e.preventDefault();
      void save();
      return;
    }
    if (editableTarget(e.target)) return;
    if (e.shiftKey && !modifier && e.key.toLowerCase() === "g") {
      e.preventDefault();
      groupSelection();
      return;
    }
    if (e.shiftKey && !modifier && e.key.toLowerCase() === "u") {
      e.preventDefault();
      ungroupSelection();
      return;
    }
    if (modifier && e.key.toLowerCase() === "z") {
      e.preventDefault();
      undo(e.shiftKey);
      return;
    }
    if (modifier && e.key.toLowerCase() === "y") {
      e.preventDefault();
      undo(true);
      return;
    }
    if (modifier && e.key.toLowerCase() === "d") {
      e.preventDefault();
      duplicate();
      return;
    }
    if (e.key === "Escape") {
      setSelected("");
      setPlaying(false);
      return;
    }
    if (e.code === "Space" && e.target === document.body) {
      e.preventDefault();
      setPlaying((v) => !v);
      return;
    }
    if (e.key.toLowerCase() === "s" && !modifier) {
      setSnapping((v) => !v);
      return;
    }
    if (
      !selection.length ||
      selectionLocked ||
      (e.target instanceof Element &&
        e.target.closest("[data-canvas-view-controls]"))
    )
      return;
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      remove();
      return;
    }
    const delta = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }[e.key];
    if (delta) {
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      const bounds = selectionBounds(selection)!;
      commit(
        transformOverlayItems(current, selectedItems, {
          ...bounds,
          x: bounds.x + delta[0] * step,
          y: bounds.y + delta[1] * step,
        }),
      );
    }
  });
  useEffect(() => {
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);
}
