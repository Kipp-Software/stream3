import type { MetricValue, SourceConfig } from "./metrics";
export type SampleMetric = {
  path: string[];
  key: string;
  type: "number" | "string" | "boolean";
};
export const normalizeSourceId = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "")
    .slice(0, 40);
const segment = (value: string) => {
  const key = value.toLowerCase().replace(/[^a-z0-9_]/g, "_");
  if (!/^[a-z][a-z0-9_]*$/.test(key))
    throw new Error(`Field "${value}" must start with a letter`);
  return key;
};
const quoted = (token: string | undefined) =>
  token?.startsWith('"') || token?.startsWith("'");
const readString = (token: string): string => {
  if (token.startsWith('"')) return JSON.parse(token);
  if (token.length < 2 || !token.endsWith("'"))
    throw new Error("Unterminated string");
  // Convert delimiters and escapes only; preserve JSON escape validation without evaluating code.
  const body = token
    .slice(1, -1)
    .replace(/\\[\s\S]|"/g, (part) =>
      part === "\\'" ? "'" : part === '"' ? '\\"' : part,
    );
  return JSON.parse(`"${body}"`);
};
/** A bounded sample parser with either quote style and bare scalar type declarations. */
export function parseMetricSampleStructure(text: string): {
  fields: SampleMetric[];
  roots: string[];
} {
  if (!text.trim() || text.length > 32000)
    throw new Error("Enter sample JSON up to 32,000 characters");
  const tokens =
    text.match(
      /"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|[{}:,]|[a-zA-Z_]+|\S/g,
    ) ?? [];
  let at = 0;
  const result: SampleMetric[] = [];
  const roots: string[] = [];
  const keys = new Set<string>();
  const object = (path: string[], depth: number) => {
    if (depth > 8) throw new Error("Use at most 8 levels of nesting");
    if (tokens[at++] !== "{") throw new Error("Sample JSON must be an object");
    const fields = new Set<string>();
    if (tokens[at] === "}") {
      at++;
      return;
    }
    while (at < tokens.length) {
      const token = tokens[at++];
      if (!quoted(token))
        throw new Error("Put field names in single or double quotes");
      const name = readString(token);
      if (fields.has(name)) throw new Error(`Duplicate field: ${name}`);
      fields.add(name);
      if (path.length === 0) roots.push(segment(name));
      if (tokens[at++] !== ":")
        throw new Error("Expected a colon after the field name");
      const nextPath = [...path, name];
      if (tokens[at] === "{") object(nextPath, depth + 1);
      else {
        const value = tokens[at++];
        let type: SampleMetric["type"];
        if (["number", "string", "boolean"].includes(value))
          type = value as SampleMetric["type"];
        else if (value === "true" || value === "false") type = "boolean";
        else if (quoted(value)) {
          readString(value);
          type = "string";
        } else if (value && Number.isFinite(Number(value))) type = "number";
        else
          throw new Error(
            "Use numbers, text, booleans, nested objects, or number/string/boolean type names",
          );
        const key = nextPath.map(segment).join(".");
        if (key.length > 159)
          throw new Error("Metric paths must be at most 159 characters");
        if (keys.has(key))
          throw new Error(`Fields map to the same metric: ${key}`);
        keys.add(key);
        result.push({ path: nextPath, key, type });
        if (result.length > 100)
          throw new Error("Use at most 100 sample metrics");
      }
      if (tokens[at] === "}") {
        at++;
        return;
      }
      if (tokens[at++] !== ",")
        throw new Error("Expected a comma or closing brace");
    }
    throw new Error("Expected a closing brace");
  };
  object([], 1);
  if (at !== tokens.length)
    throw new Error("Unexpected content after sample JSON");
  if (!result.length)
    throw new Error("Include at least one metric in the sample");
  return { fields: result, roots };
}
export function parseMetricSample(text: string): SampleMetric[] {
  return parseMetricSampleStructure(text).fields;
}
export function customMetricValues(
  source: Pick<SourceConfig, "sample">,
  input: unknown,
): Record<string, MetricValue> {
  const object = (value: unknown): value is Record<string, unknown> =>
    value !== null && typeof value === "object" && !Array.isArray(value);
  if (!object(input))
    throw new Error("Custom sources must return a JSON object");
  const result: Record<string, MetricValue> = Object.create(null);
  if (source.sample) {
    for (const metric of parseMetricSample(source.sample)) {
      let value: unknown = input;
      for (const [index, part] of metric.path.entries()) {
        if (value == null) break;
        if (!object(value))
          throw new Error(
            `Expected object at ${metric.path.slice(0, index).join(".")}`,
          );
        value = Object.hasOwn(value, part) ? value[part] : null;
      }
      if (value == null) value = null;
      if (
        value !== null &&
        (typeof value !== metric.type ||
          (typeof value === "number" && !Number.isFinite(value)))
      )
        throw new Error(`Expected ${metric.type} at ${metric.path.join(".")}`);
      result[metric.key] = value as MetricValue;
    }
  } else {
    // Existing integrations keep discovery from their responses until a sample is supplied.
    const visit = (
      value: Record<string, unknown>,
      path: string[],
      depth: number,
    ) => {
      if (depth > 8) throw new Error("Use at most 8 levels of nesting");
      for (const [name, child] of Object.entries(value)) {
        const next = [...path, segment(name)];
        if (object(child)) visit(child, next, depth + 1);
        else {
          if (
            child !== null &&
            !["number", "string", "boolean"].includes(typeof child)
          )
            throw new Error("Expected a scalar metric");
          const key = next.join(".");
          if (key.length > 159)
            throw new Error("Metric paths must be at most 159 characters");
          if (typeof child === "number" && !Number.isFinite(child))
            throw new Error(`Expected a finite number at ${key}`);
          if (Object.hasOwn(result, key))
            throw new Error(`Fields map to the same metric: ${key}`);
          result[key] = child as MetricValue;
          if (Object.keys(result).length > 100)
            throw new Error("Use at most 100 metrics");
        }
      }
    };
    visit(input, [], 1);
  }
  return result;
}
