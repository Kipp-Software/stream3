import type { OverlaySummary } from "@stream3/contracts";

export function isSavedTemplate(overlay: OverlaySummary) {
  return overlay.template && !overlay.archived && !overlay.trashed;
}

export function suggestOverlayName(
  base: string,
  overlays: readonly OverlaySummary[],
) {
  const names = new Set(
    overlays
      .filter((overlay) => !overlay.trashed)
      .map((overlay) => overlay.name.toLowerCase()),
  );
  let name = base;
  for (let number = 2; names.has(name.toLowerCase()); number++) {
    const suffix = ` ${number}`;
    name = base.slice(0, 100 - suffix.length).trimEnd() + suffix;
  }
  return name;
}
