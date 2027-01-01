import { useMemo, useSyncExternalStore } from "react";
import type { Overlay } from "@stream3/contracts";

type CssDraft = {
  base: string;
  source: string;
  savedSource: string;
  review?: boolean;
  editId?: string;
};
const volatile = new Map<string, CssDraft>();
const listeners = new Set<() => void>();
let revision = 0;

export function cssDraftKeys(
  hostId: string,
  overlayId: string,
  layerId: string,
  version?: number,
) {
  return {
    scoped:
      "stream3-css-host:" +
      JSON.stringify([hostId, overlayId, layerId, version ?? null]),
    legacy: `stream3-css:${overlayId}:${layerId}${version ? `:v${version}` : ""}`,
  };
}
export type CssDraftKeys = ReturnType<typeof cssDraftKeys>;

function readRecord(key: string): CssDraft | null {
  try {
    const value =
      volatile.get(key) ?? JSON.parse(localStorage.getItem(key) ?? "null");
    if (typeof value?.base === "string" && typeof value.source === "string")
      return value;
  } catch {}
  return null;
}

export function unfinishedCssDraft(value: CssDraft | null): value is CssDraft {
  return (
    !!value &&
    (value.review === true ||
      (value.source !== value.savedSource && value.source !== value.base))
  );
}

// A save receipt has its own key so even a simultaneous write in another
// renderer cannot replace that renderer's draft. Pre-ID drafts use one legacy
// receipt until their next edit assigns an ID.
function receiptKey(key: string, draft: CssDraft) {
  return key + ":saved:" + (draft.editId ?? "legacy");
}

export function readCssDraft(key: string): CssDraft | null {
  const draft = readRecord(key);
  return draft && (readRecord(receiptKey(key, draft)) ?? draft);
}

function putRecord(key: string, value: CssDraft) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    volatile.delete(key);
  } catch {
    volatile.set(key, value);
  }
}

function removeReceipt(key: string) {
  volatile.delete(key);
  try {
    localStorage.removeItem(key);
  } catch {}
}

export function writeCssDraft(key: string, value: CssDraft) {
  const previous = readCssDraft(key);
  const draft = { ...value, editId: crypto.randomUUID() };
  putRecord(key, draft);
  if (previous) removeReceipt(receiptKey(key, previous));
  if (unfinishedCssDraft(previous) !== unfinishedCssDraft(draft)) notify();
  return draft;
}

export function acknowledgeCssDraft(
  key: string,
  expected: CssDraft | null,
  value: CssDraft,
) {
  if (!expected) return;
  const stillCurrent = () => {
    const current = readRecord(key);
    return current !== null && current.editId === expected.editId;
  };
  if (!stillCurrent()) return;
  const receipt = receiptKey(key, expected);
  putRecord(receipt, { ...value, editId: expected.editId });
  if (!stillCurrent()) removeReceipt(receipt);
  notify();
}

function notify() {
  revision++;
  for (const listener of listeners) listener();
}

function storageChanged(event: StorageEvent) {
  if (
    event.storageArea === window.localStorage &&
    (event.key === null || event.key.startsWith("stream3-css-host:"))
  )
    notify();
}

function subscribe(listener: () => void) {
  if (!listeners.size) {
    window.addEventListener("storage", storageChanged);
    revision++;
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) window.removeEventListener("storage", storageChanged);
  };
}

export function selectUnfinishedLayerCss(
  hostId: string | undefined,
  overlay?: Overlay,
) {
  let lastRevision = -1;
  let layer: Overlay["layers"][number] | undefined;
  return () => {
    if (lastRevision !== revision) {
      layer = hostId
        ? overlay?.layers.find((item) => {
            const draft = readCssDraft(
              cssDraftKeys(hostId, overlay.id, item.id).scoped,
            );
            return unfinishedCssDraft(draft);
          })
        : undefined;
      lastRevision = revision;
    }
    return layer;
  };
}

export function useUnfinishedLayerCss(
  hostId: string | undefined,
  overlay?: Overlay,
) {
  const getSnapshot = useMemo(
    () => selectUnfinishedLayerCss(hostId, overlay),
    [hostId, overlay],
  );
  return useSyncExternalStore(subscribe, getSnapshot);
}
