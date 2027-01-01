import { useEffect, useRef, useState, type PointerEvent } from "react";
import type { ApiAction } from "@stream3/contracts";
import { useLocalAction } from "../ui/useLocalAction";

type Move = {
  id: string;
  base: string[];
  visible: string[];
  next: string[];
  slots: { id: string; top: number; height: number }[];
  list: HTMLElement;
  scrollTop: number;
  y: number;
  active: boolean;
  keyboard: boolean;
};

export function useOverlayOrder(
  ids: string[],
  disabled: boolean,
  action: ApiAction,
  scope: string,
) {
  const { run, pending } = useLocalAction(action);
  const current = useRef<Move | null>(null);
  const [preview, setPreview] = useState<Move | null>(null);
  const [announcement, announce] = useState("");
  const finish = (cancel = false) => {
    const move = current.current;
    current.current = null;
    if (!move?.active || cancel) setPreview(null);
    if (!move?.active) return;
    if (cancel) {
      announce("Move cancelled.");
      return;
    }
    if (move.next.every((id, index) => id === move.visible[index])) {
      setPreview(null);
      return;
    }
    const next = [...move.base];
    const source = next.indexOf(move.id);
    const index = move.next.indexOf(move.id);
    const neighbor = move.next[index + 1] ?? move.next[index - 1];
    if (!neighbor) {
      setPreview(null);
      return;
    }
    next.splice(source, 1);
    next.splice(
      next.indexOf(neighbor) + (index === move.next.length - 1 ? 1 : 0),
      0,
      move.id,
    );
    if (next.every((id, i) => id === move.base[i])) {
      setPreview(null);
      return;
    }
    void run("Reorder overlays", "/api/overlay/reorder", {
      ids: next,
      baseIds: move.base,
    }).then(
      (result) => {
        setPreview(null);
        announce(
          result ? "Overlay order saved." : "Overlay order was not saved.",
        );
      },
      () => {
        setPreview(null);
        announce("Overlay order was not saved.");
      },
    );
  };
  const orderKey = ids.join("\0");
  const [previousContext, setPreviousContext] = useState({
    scope,
    orderKey,
    disabled,
  });
  if (
    previousContext.scope !== scope ||
    previousContext.orderKey !== orderKey ||
    previousContext.disabled !== disabled
  ) {
    setPreviousContext({ scope, orderKey, disabled });
    setPreview(null);
    if (preview?.active) announce("Move cancelled.");
  }
  useEffect(() => {
    current.current = null;
  }, [scope, orderKey, disabled]);
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && current.current) {
        event.preventDefault();
        event.stopImmediatePropagation();
        finish(true);
      }
    };
    window.addEventListener("keydown", escape, true);
    return () => window.removeEventListener("keydown", escape, true);
  });
  const begin = (
    id: string,
    target: HTMLElement,
    y: number,
    keyboard: boolean,
  ) => {
    if (disabled || pending) return;
    const list = target.closest<HTMLElement>("[data-overlay-list]")!;
    const slots = Array.from(
      list.querySelectorAll<HTMLElement>("[data-overlay-row]"),
      (row) => ({
        id: row.dataset.overlayRow!,
        top: row.getBoundingClientRect().top,
        height: row.getBoundingClientRect().height,
      }),
    );
    current.current = {
      id,
      base: ids,
      visible: slots.map((slot) => slot.id),
      next: slots.map((slot) => slot.id),
      slots,
      list,
      scrollTop: list.scrollTop,
      y,
      active: keyboard,
      keyboard,
    };
    if (keyboard) {
      setPreview({ ...current.current });
      announce("Picked up. Arrow keys move, Enter drops, Escape cancels.");
    }
  };
  const moveTo = (index: number) => {
    const move = current.current!;
    move.next = move.visible.filter((id) => id !== move.id);
    move.next.splice(
      Math.max(0, Math.min(move.next.length, index)),
      0,
      move.id,
    );
    setPreview({ ...move });
    announce(
      `Position ${move.next.indexOf(move.id) + 1} of ${move.next.length}.`,
    );
  };
  return {
    pending,
    announcement,
    offset(id: string) {
      if (!preview || ids.join("\0") !== preview.base.join("\0")) return 0;
      return (
        preview.slots[preview.next.indexOf(id)]?.top -
          preview.slots[preview.visible.indexOf(id)]?.top || 0
      );
    },
    dragging:
      preview && ids.join("\0") === preview.base.join("\0")
        ? preview.id
        : undefined,
    handle(id: string) {
      return {
        disabled: disabled || !!pending,
        onPointerDown(event: PointerEvent<HTMLButtonElement>) {
          if (event.button !== 0) return;
          begin(id, event.currentTarget, event.clientY, false);
          event.currentTarget.setPointerCapture(event.pointerId);
        },
        onPointerMove(event: PointerEvent<HTMLButtonElement>) {
          const move = current.current;
          if (!move || move.keyboard) return;
          if (!move.active && Math.abs(event.clientY - move.y) < 5) return;
          move.active = true;
          const bounds = move.list.getBoundingClientRect();
          if (event.clientY < bounds.top + 30) move.list.scrollTop -= 10;
          if (event.clientY > bounds.bottom - 30) move.list.scrollTop += 10;
          const y = event.clientY + move.list.scrollTop - move.scrollTop;
          const index = move.slots.findIndex(
            (slot) => y < slot.top + slot.height / 2,
          );
          const target = index < 0 ? move.slots.length : index;
          moveTo(target - (target > move.visible.indexOf(id) ? 1 : 0));
        },
        onPointerUp() {
          finish();
        },
        onPointerCancel() {
          finish(true);
        },
        onLostPointerCapture() {
          if (current.current && !current.current.keyboard) finish(true);
        },
        onKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
          if (event.key === " " || event.key === "Enter") {
            event.preventDefault();
            if (current.current?.keyboard) finish();
            else begin(id, event.currentTarget, 0, true);
          } else if (
            current.current?.keyboard &&
            ["ArrowUp", "ArrowDown"].includes(event.key)
          ) {
            event.preventDefault();
            moveTo(
              current.current.next.indexOf(id) +
                (event.key === "ArrowUp" ? -1 : 1),
            );
          }
        },
      };
    },
  };
}
