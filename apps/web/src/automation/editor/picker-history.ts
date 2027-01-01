import { useSyncExternalStore } from "react";

export type PickerKind = "action" | "trigger";
type History = { favorites: string[]; recent: string[] };
const storageKey = "stream3.automation-picker.";
const empty = (): History => ({ favorites: [], recent: [] });
export function parsePickerHistory(raw: string | null): History {
  try {
    const value: unknown = JSON.parse(raw ?? "null");
    if (!value || typeof value !== "object") return empty();
    const keys = (input: unknown) =>
      Array.isArray(input)
        ? [
            ...new Set(
              input.filter(
                (key): key is string =>
                  typeof key === "string" && key.length <= 512,
              ),
            ),
          ]
        : [];
    return {
      favorites: keys("favorites" in value ? value.favorites : null),
      recent: keys("recent" in value ? value.recent : null).slice(0, 20),
    };
  } catch {
    return empty();
  }
}
export function rememberPickerChoice(history: History, key: string): History {
  return {
    ...history,
    recent: [key, ...history.recent.filter((item) => item !== key)].slice(
      0,
      20,
    ),
  };
}
function createHistory(kind: PickerKind) {
  let snapshot: History | undefined;
  const listeners = new Set<() => void>();
  const read = () => {
    try {
      return parsePickerHistory(localStorage.getItem(storageKey + kind));
    } catch {
      return empty();
    }
  };
  const notify = () => listeners.forEach((listener) => listener());
  const storage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== storageKey + kind) return;
    snapshot = read();
    notify();
  };
  return {
    getSnapshot: () => (snapshot ??= read()),
    subscribe: (listener: () => void) => {
      if (!listeners.size) window.addEventListener("storage", storage);
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (!listeners.size) window.removeEventListener("storage", storage);
      };
    },
    update: (change: (value: History) => History) => {
      snapshot = change(snapshot ?? read());
      try {
        localStorage.setItem(storageKey + kind, JSON.stringify(snapshot));
      } catch {
        /* Keep session preferences when device storage is unavailable. */
      }
      notify();
    },
  };
}
const stores = {
  action: createHistory("action"),
  trigger: createHistory("trigger"),
};
export function usePickerHistory(kind: PickerKind) {
  const store = stores[kind];
  const history = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
  return {
    ...history,
    remember: (key: string) =>
      store.update((value) => rememberPickerChoice(value, key)),
    toggle: (key: string) =>
      store.update((value) => ({
        ...value,
        favorites: value.favorites.includes(key)
          ? value.favorites.filter((item) => item !== key)
          : [...value.favorites, key],
      })),
  };
}
