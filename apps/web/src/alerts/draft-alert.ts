import {
  activityFields,
  alertEventLabel,
  alertMismatch,
  alertPlatforms,
  alertVariables,
  layerVisible,
  type Activity,
  type AlertFilter,
  type AlertVariable,
  type Overlay,
} from "@stream3/contracts";

export type DraftAlertPlayback = {
  draft: Overlay;
  event: Activity;
  layerIds: ReadonlySet<string>;
};

function mismatchReason(event: Activity, rule: AlertFilter) {
  const mismatch = alertMismatch(event, rule);
  switch (mismatch) {
    case undefined:
      return undefined;
    case "event":
      return rule.event === "all"
        ? "Needs an explicit trigger"
        : `Needs ${alertEventLabel(rule.event, rule.platform)}`;
    case "platform":
      return `Needs ${alertPlatforms[rule.platform!]}`;
    case "reward-status":
      return "Needs a reward status condition";
    case "source":
      return `Needs source ${rule.sourceId}`;
    case "event-type":
      return `Needs ${rule.eventType}`;
    case "threshold":
      return "Different threshold";
    case "tier":
      return `Needs tier ${rule.tier}`;
  }
  const { field, operator, value } = mismatch;
  const label =
    field === "quantity" && event.type === "cheer"
      ? "Bits"
      : Object.hasOwn(alertVariables, field)
        ? alertVariables[field as AlertVariable]
        : field;
  if (activityFields(event)[field] == null) return `Missing ${label}`;
  const expected =
    typeof value === "number" && Number.isSafeInteger(value)
      ? value.toLocaleString("en-US")
      : String(value);
  switch (operator) {
    case "gte":
      return label === "Bits"
        ? `Needs at least ${expected} Bits`
        : `${label} must be at least ${expected}`;
    case "lte":
      return label === "Bits"
        ? `Needs at most ${expected} Bits`
        : `${label} must be at most ${expected}`;
    case "contains":
      return `${label} must contain “${value}”`;
    case "eq":
      return `${label} must equal ${expected}`;
  }
}

/** Test automatic event routing only. An action can target a layer explicitly in Live. */
export function draftAlertResults(draft: Overlay, event: Activity) {
  const rows = draft.layers
    .filter((layer) => layer.kind === "alert")
    .map((layer) => ({
      id: layer.id,
      name: layer.name,
      reason: !layerVisible(draft, layer)
        ? "Hidden"
        : layer.alert?.playback === "actions"
          ? "Actions only"
          : (event.targetLayerId && layer.id !== event.targetLayerId) ||
              (event.targetOverlayId && draft.id !== event.targetOverlayId)
            ? "Different target"
            : mismatchReason(event, layer.alert ?? { event: "all" }),
    }));
  const layerIds = new Set(
    rows.filter((row) => !row.reason).map((row) => row.id),
  );
  return { rows, playback: { draft, event, layerIds } };
}
