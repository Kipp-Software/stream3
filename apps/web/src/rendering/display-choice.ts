import { isFrameChoice } from "@stream3/contracts";

const key = "stream3.display-choices";
type Choice = readonly [owner: string, choice: string];
type StorageProvider = () => Pick<Storage, "getItem" | "setItem">;
const limit = 64;
function recent(storage: StorageProvider): Choice[] {
  try {
    const raw = storage().getItem(key);
    if (!raw || raw.length > 65536) return [];
    const rows: unknown = JSON.parse(raw);
    if (!Array.isArray(rows)) return [];
    return rows
      .slice(0, limit)
      .filter(
        (row): row is Choice =>
          Array.isArray(row) &&
          row.length === 2 &&
          typeof row[0] === "string" &&
          row[0].length <= 512 &&
          isFrameChoice(row[1]),
      );
  } catch {
    return [];
  }
}

/** Only the parent knows the opaque storage owner. Published frames may set one
 * display choice. No Studio setting, action or arbitrary storage key is exposed. */
export function openDisplayChoice(
  digest: string,
  layer: string,
  storage: StorageProvider = () => window.localStorage,
) {
  const owner = JSON.stringify([digest, layer]);
  const initial = recent(storage).find(([id]) => id === owner)?.[1] ?? null;
  let current = initial;
  let last = -Infinity;
  let pending: ReturnType<typeof setTimeout> | undefined;
  function flush() {
    if (pending !== undefined) clearTimeout(pending);
    pending = undefined;
    last = performance.now();
    const rows = recent(storage).filter(([id]) => id !== owner);
    if (current !== null) rows.unshift([owner, current]);
    try {
      storage().setItem(key, JSON.stringify(rows.slice(0, limit)));
    } catch {
      /* Storage can be disabled in an embedded browser. The frame retains its session value. */
    }
  }
  return {
    initial,
    remember: (value: string | null) => {
      if (current === value || (value !== null && !isFrameChoice(value)))
        return;
      current = value;
      const remaining = 250 - (performance.now() - last);
      if (remaining <= 0) flush();
      else pending ??= setTimeout(flush, remaining);
    },
    close() {
      if (pending !== undefined) flush();
    },
  };
}
