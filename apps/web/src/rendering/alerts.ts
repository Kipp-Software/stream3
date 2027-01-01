import {
  activityFields,
  alertFields,
  alertVariables,
  sampleAlertActivity,
  type Activity,
  type OverlayLayer,
  interpolateVariables,
  type MetricsSnapshot,
} from "@stream3/contracts";
export const previewActivity = sampleAlertActivity;
export function alertCaption(
  layer: OverlayLayer,
  event?: Activity,
  metrics?: MetricsSnapshot,
) {
  const sample = event ?? previewActivity(layer.alert);
  const fields = activityFields(sample);
  const known = new Set([
    ...Object.keys(alertVariables),
    ...alertFields(layer.alert ?? { event: "all" }, metrics).map(
      (field) => field.name,
    ),
  ]);
  let used = false;
  const caption = layer.text.replace(
    /\{\{\s*([a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*)\s*\}\}|(?<!\{)\{([a-z][a-z0-9_.]*(?:\|[^{}]*)?)\}(?!\})/g,
    (token, workspace: string | undefined, key: string) => {
      if (workspace && metrics) {
        used = true;
        return interpolateVariables(token, metrics.variables, metrics.metrics);
      }
      if (!key) return token;
      const [name, ...fallback] = key.split("|");
      if (!known.has(name)) return token;
      used = true;
      const value = fields[name];
      return value === undefined || value === null || value === ""
        ? fallback.length
          ? fallback.join("|")
          : name === "message"
            ? ""
            : "—"
        : String(value);
    },
  );
  return !event || used ? caption : `${event.name} | ${event.detail}`;
}
