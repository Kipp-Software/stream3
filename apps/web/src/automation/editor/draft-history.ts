import type { AutomationDefinition } from "@stream3/contracts";

export type ActionHistory = {
  past: readonly AutomationDefinition[];
  future: readonly AutomationDefinition[];
  merge?: { key: string; at: number };
};
export type HistoryEdit = { key: string; at: number };
export const emptyActionHistory: ActionHistory = { past: [], future: [] };
const maxEntries = 50;
const maxBytes = 512 * 1024;
export const sameActionDefinition = (
  a: AutomationDefinition,
  b: AutomationDefinition,
) => a === b || JSON.stringify(a) === JSON.stringify(b);

function bounded(
  entries: readonly AutomationDefinition[],
): readonly AutomationDefinition[] {
  let bytes = 0;
  const kept: AutomationDefinition[] = [];
  for (const entry of entries.slice(-maxEntries).toReversed()) {
    bytes += new TextEncoder().encode(JSON.stringify(entry)).length;
    if (bytes > maxBytes) break;
    kept.push(entry);
  }
  return kept.reverse();
}

export function recordActionEdit(
  history: ActionHistory,
  previous: AutomationDefinition,
  merge?: HistoryEdit,
): ActionHistory {
  const coalesce =
    merge &&
    history.merge?.key === merge.key &&
    merge.at >= history.merge.at &&
    merge.at - history.merge.at < 750;
  return {
    past: coalesce ? history.past : bounded([...history.past, previous]),
    future: [],
    ...(merge ? { merge } : {}),
  };
}

export type HistoryDirection = "undo" | "redo";
export function moveActionHistory(
  history: ActionHistory,
  definition: AutomationDefinition,
  direction: HistoryDirection,
): { history: ActionHistory; definition: AutomationDefinition } | null {
  const from = direction === "undo" ? history.past : history.future;
  const next = from.at(-1);
  if (!next) return null;
  return {
    definition: next,
    history:
      direction === "undo"
        ? {
            past: from.slice(0, -1),
            future: bounded([...history.future, definition]),
          }
        : {
            past: bounded([...history.past, definition]),
            future: from.slice(0, -1),
          },
  };
}
