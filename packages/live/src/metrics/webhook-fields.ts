import {
  parseMetricSample,
  parseMetricSampleStructure,
  type CustomEventDefinition,
} from "@stream3/contracts";

/** Append provider root fields without rewriting user examples, types or paths. */
export function appendMissingWebhookFields(
  sample: string,
  defaults: string,
  occupied: readonly string[] = [],
): string {
  const fields = parseMetricSample(defaults).filter(
    (field) => field.path.length === 1,
  );
  const roots = new Set(parseMetricSampleStructure(sample).roots);
  for (const name of occupied) roots.add(name);
  const missing = fields.filter((field) => !roots.has(field.key));
  if (!missing.length) return sample;
  const end = sample.lastIndexOf("}");
  const addition = missing
    .map((field) => `${JSON.stringify(field.path[0])}: ${field.type}`)
    .join(", ");
  const merged = `${sample.slice(0, end)}, ${addition}${sample.slice(end)}`;
  parseMetricSample(merged);
  return merged;
}

export function appendMissingWebhookDefinitionFields(
  existing: CustomEventDefinition,
  provider: CustomEventDefinition,
): CustomEventDefinition {
  const sample = appendMissingWebhookFields(
    existing.sample,
    provider.sample,
    Object.keys(existing.structuredFields ?? {}),
  );
  const occupied = new Set(parseMetricSampleStructure(sample).roots);
  const structuredFields = { ...existing.structuredFields };
  for (const [key, type] of Object.entries(provider.structuredFields ?? {}))
    if (!occupied.has(key) && !Object.hasOwn(structuredFields, key))
      structuredFields[key] = type;
  return {
    ...existing,
    sample,
    ...(Object.keys(structuredFields).length ? { structuredFields } : {}),
  };
}
