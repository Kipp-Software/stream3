import type { AutomationDefinition, AutomationDraft } from "./automation";
export const automationImportBytes = 2 * 1024 * 1024;
export type AutomationImportMode = "copy" | "skip" | "replace";
/** Selection and dependency validation are shared by preview and the transactional importer. */
export function automationImportSelection(
  definitions: readonly AutomationDefinition[],
  selection: readonly string[] = definitions.map((item) => item.id),
) {
  const catalog = new Map(definitions.map((item) => [item.id, item]));
  if (catalog.size !== definitions.length)
    throw new Error("Duplicate action IDs in package.");
  const selected = new Set(selection);
  if (
    selected.size !== selection.length ||
    selection.some((id) => !catalog.has(id))
  )
    throw new Error("Invalid action selection.");
  if (!selected.size) throw new Error("Select at least one action.");
  const items = definitions.filter((item) => selected.has(item.id));
  for (const item of items)
    for (const step of item.steps) {
      if (
        (step.type === "call" || step.type === "enqueue") &&
        !selected.has(step.automationId)
      ) {
        throw new Error(
          catalog.has(step.automationId)
            ? `${item.name} requires ${catalog.get(step.automationId)!.name}. Select that action too.`
            : `Missing reusable action ${step.automationId} required by ${item.name}.`,
        );
      }
    }
  return items;
}
export function automationImportConflicts(
  definitions: readonly AutomationDefinition[],
  drafts: readonly AutomationDraft[],
) {
  const existing = new Map(drafts.map((draft) => [draft.definition.id, draft]));
  return definitions.filter((item) => existing.has(item.id));
}
