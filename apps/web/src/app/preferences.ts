import { useMemo, useSyncExternalStore } from "react";

export const workspaceChoices = [
  "native",
  "overlays",
  "automations",
  "obs-studio",
] as const;
export type WorkspaceChoice = (typeof workspaceChoices)[number];
// null shows the welcome screen. An empty selection keeps all pages in the sidebar.
export type WorkspacePreferences = readonly WorkspaceChoice[] | null;
export type WorkspaceControls = {
  preferences: WorkspacePreferences;
  onPreferences: (next: readonly WorkspaceChoice[]) => boolean;
};

export function workspaceStorageKey(hostId: string) {
  return `stream3-workspace:${hostId}`;
}

export function parseWorkspacePreferences(
  raw: string | null,
): WorkspacePreferences {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value) || value.length > workspaceChoices.length)
      return null;
    const selected = workspaceChoices.filter((choice) =>
      value.includes(choice),
    );
    return selected.length === value.length ? selected : null;
  } catch {
    return null;
  }
}

function workspaceStore(hostId?: string) {
  const key = hostId && workspaceStorageKey(hostId);
  const read = () => {
    try {
      return key ? localStorage.getItem(key) : null;
    } catch {
      return null;
    }
  };
  let snapshot = read();
  const subscribers = new Set<() => void>();
  function update(raw: string | null) {
    if (snapshot === raw) return;
    snapshot = raw;
    subscribers.forEach((notify) => notify());
  }
  function storage(event: StorageEvent) {
    if (event.key === key || event.key === null) update(read());
  }
  return {
    getSnapshot: () => snapshot,
    subscribe: (notify: () => void) => {
      if (!subscribers.size) window.addEventListener("storage", storage);
      subscribers.add(notify);
      update(read());
      return () => {
        subscribers.delete(notify);
        if (!subscribers.size) window.removeEventListener("storage", storage);
      };
    },
    save: (next: readonly WorkspaceChoice[]) => {
      if (!key) return false;
      const raw = JSON.stringify(next);
      try {
        localStorage.setItem(key, raw);
      } catch {
        return false;
      }
      update(raw);
      return true;
    },
  };
}

export function useWorkspacePreferences(hostId?: string): WorkspaceControls {
  const store = useMemo(() => workspaceStore(hostId), [hostId]);
  const raw = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
  const preferences = useMemo(() => parseWorkspacePreferences(raw), [raw]);
  return { preferences, onPreferences: store.save };
}
