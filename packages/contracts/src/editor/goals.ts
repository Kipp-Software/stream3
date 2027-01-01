import {
  compiledReferences,
  interpolateVariables,
  resolveBinding,
} from "../automation/variables";
import {
  metricKeyPattern,
  type MetricsSnapshot,
} from "../integrations/metrics";
import type { Overlay, OverlayLayer } from "./overlay";

export const goalFields = [
  "current",
  "target",
  "percent",
  "remaining",
] as const;
type GoalField = (typeof goalFields)[number];
function isGoalField(key: string): key is GoalField {
  return goalFields.some((field) => field === key);
}

// Consume a workspace reference as a whole. Neither its name nor the value
// substituted for it should ever be interpreted as another placeholder.
const captionToken = /\{\{([^{}]*)\}\}|\{([^{}]*)\}|[{}]/g;

export function resolveGoal(layer: OverlayLayer, snapshot?: MetricsSnapshot) {
  const { binding, text } = layer;
  const variables = snapshot?.variables ?? {};
  const metrics = snapshot?.metrics ?? {};
  const target = binding?.target;
  const reading = binding
    ? resolveBinding(binding.expression, variables, metrics, target)
    : undefined;
  const numeric = typeof reading?.value === "number" ? reading.value : null;
  const current = layer.kind === "progress" ? numeric : reading?.value;
  const ratio = numeric != null && target ? (numeric / target) * 100 : NaN;
  const fields: Record<GoalField, string> = {
    current: current == null ? "—" : String(current),
    target: target == null ? "—" : String(target),
    percent: Number.isFinite(ratio) ? `${Math.round(ratio)}%` : "—",
    remaining:
      numeric != null && target
        ? String(Number(Math.max(0, target - numeric).toPrecision(12)))
        : "—",
  };
  const caption = text.replace(
    captionToken,
    (token, workspace: string | undefined, local: string | undefined) => {
      if (workspace !== undefined && metricKeyPattern.test(workspace.trim()))
        return interpolateVariables(token, variables, metrics);
      const key = local?.trim() ?? "";
      if (isGoalField(key)) return fields[key];
      return layer.kind === "progress" || binding ? "—" : token;
    },
  );
  return { caption, current, fill: reading?.percent ?? 0, reading };
}

/** Drafts may be incomplete. Verify configuration independently of live
 * readings, which can be missing temporarily or change after publication. */
export function goalProblem(layer: OverlayLayer) {
  const { binding } = layer;
  if (layer.kind !== "progress" && layer.kind !== "text") return;
  const counts = (message: string) => ({ field: "counts" as const, message });
  if (layer.kind === "progress") {
    if (!binding?.expression.trim())
      return counts(
        "Choose a metric, enter a manual count or set a custom expression.",
      );
    if (!binding.target || binding.target <= 0)
      return counts("Set a positive goal target.");
    if (
      !compiledReferences(binding.expression).length &&
      resolveBinding(binding.expression, {}, {}).error
    )
      return counts("Enter a custom expression with a finite result.");
  }
  for (const [token, workspace, local] of layer.text.matchAll(captionToken)) {
    if (workspace !== undefined && metricKeyPattern.test(workspace.trim()))
      continue;
    const key = local?.trim() ?? "";
    if (!isGoalField(key)) {
      if (layer.kind === "text" && !binding) continue;
      return {
        field: "caption" as const,
        message:
          token.length > 32
            ? "Replace or remove the invalid caption field."
            : `Replace “${token}” with a caption field or remove it.`,
      };
    }
    if (!binding)
      return counts(`Set an expression or remove ${token} from the text.`);
    if (key !== "current" && !binding.target)
      return counts(`Set a goal target or remove ${token} from the text.`);
  }
}

export function publicationGoalProblem(overlay: Overlay) {
  for (const layer of overlay.layers) {
    const issue = goalProblem(layer);
    if (issue) return { ...issue, layerId: layer.id, name: layer.name };
  }
}
