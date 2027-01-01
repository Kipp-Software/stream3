import type {
  MetricReading,
  MetricValue,
  VariableDefinition,
  VariableValue,
} from "../integrations/metrics";
import { metricKeyPattern, VariableSchema } from "../integrations/metrics";
import * as Schema from "effect/Schema";

type Node =
  | { kind: "number"; value: number }
  | { kind: "ref"; name: string }
  | { kind: "binary"; op: string; left: Node; right: Node }
  | { kind: "negative"; child: Node };
export type ExpressionToken = { text: string; from: number; to: number };
export class ExpressionError extends Error {
  constructor(
    message: string,
    readonly from: number,
    readonly to: number,
  ) {
    super(message);
  }
}
export function expressionTokens(expression: string): ExpressionToken[] {
  return [
    ...expression.matchAll(
      /[a-zA-Z_][a-zA-Z0-9_]*(?:\.[a-zA-Z_][a-zA-Z0-9_]*)*|(?:\d+(?:\.\d+)?|\.\d+)|[()+*/-]|\S/g,
    ),
  ].map((match) => ({
    text: match[0],
    from: match.index!,
    to: match.index! + match[0].length,
  }));
}
// Bounded arithmetic grammar, not JavaScript. No calls, property access, or executable code.
export function parseExpression(expression: string): Node {
  if (!expression.trim() || expression.length > 500)
    throw new ExpressionError(
      "Enter an expression up to 500 characters",
      0,
      expression.length,
    );
  const ranges = expressionTokens(expression);
  const tokens = ranges.map((token) => token.text);
  let at = 0;
  const fail = (message: string, index: number): never => {
    const token = ranges[index] ?? ranges.at(-1);
    throw new ExpressionError(message, token?.from ?? 0, token?.to ?? 0);
  };
  const atom = (): Node => {
    const token = tokens[at++];
    if (token === "-") return { kind: "negative", child: atom() };
    if (token === "(") {
      const node = sum();
      if (tokens[at++] !== ")") fail("Expected closing parenthesis", at - 1);
      return node;
    }
    if (token && metricKeyPattern.test(token))
      return { kind: "ref", name: token };
    if (
      token &&
      /^(\d+(\.\d+)?|\.\d+)$/.test(token) &&
      Number.isFinite(Number(token))
    )
      return { kind: "number", value: Number(token) };
    return fail("Expected a metric, variable, number, or parenthesis", at - 1);
  };
  const product = (): Node => {
    let left = atom();
    while (["*", "/"].includes(tokens[at])) {
      const op = tokens[at++];
      left = { kind: "binary", op, left, right: atom() };
    }
    return left;
  };
  const sum = (): Node => {
    let left = product();
    while (["+", "-"].includes(tokens[at])) {
      const op = tokens[at++];
      left = { kind: "binary", op, left, right: product() };
    }
    return left;
  };
  const node = sum();
  if (at !== tokens.length) fail("Unexpected expression token", at);
  return node;
}
const compiled = new Map<string, Node>();
function compiledExpression(expression: string): Node {
  const cached = compiled.get(expression);
  if (cached) return cached;
  const node = parseExpression(expression);
  compiled.set(expression, node);
  if (compiled.size > 512) compiled.delete(compiled.keys().next().value!);
  return node;
}
export function compiledReferences(expression: string): string[] {
  return expressionReferences(compiledExpression(expression));
}
export function expressionReferences(node: Node): string[] {
  if (node.kind === "ref") return [node.name];
  if (node.kind === "negative") return expressionReferences(node.child);
  return node.kind === "binary"
    ? [...expressionReferences(node.left), ...expressionReferences(node.right)]
    : [];
}
export function validateVariables(
  input: unknown,
  metricKeys?: Iterable<string>,
): VariableDefinition[] {
  const definitions = [
    ...Schema.decodeUnknownSync(Schema.Array(VariableSchema))(input),
  ];
  if (definitions.length > 100) throw new Error("Use at most 100 variables");
  const names = new Set<string>();
  const nodes = new Map<string, Node>();
  const knownMetrics =
    metricKeys === undefined ? undefined : new Set(metricKeys);
  for (const d of definitions) {
    if (!/^[a-z][a-z0-9_]{0,59}$/.test(d.name) || names.has(d.name))
      throw new Error("Variable names must be unique lowercase identifiers");
    names.add(d.name);
    nodes.set(d.name, parseExpression(d.expression));
  }
  const visiting = new Set<string>(),
    visited = new Set<string>();
  const visit = (name: string) => {
    if (visiting.has(name))
      throw new Error("Variables cannot contain dependency cycles");
    if (visited.has(name)) return;
    visiting.add(name);
    for (const ref of expressionReferences(nodes.get(name)!)) {
      if (ref.includes(".")) {
        if (knownMetrics && !knownMetrics.has(ref))
          throw new Error(`Unknown metric: ${ref}`);
        continue;
      }
      if (!names.has(ref)) throw new Error(`Unknown variable: ${ref}`);
      visit(ref);
    }
    visiting.delete(name);
    visited.add(name);
  };
  for (const name of names) visit(name);
  return definitions;
}
const unavailable = (error: string | null = null): VariableValue => ({
  value: null,
  status: "unavailable",
  error,
});
export function evaluateExpression(
  expression: string,
  lookup: (name: string) => VariableValue,
  missing: "unknown" | "zero" = "unknown",
): VariableValue {
  try {
    const evaluate = (node: Node, arithmetic = false): VariableValue => {
      if (node.kind === "number")
        return { value: node.value, status: "fresh", error: null };
      if (node.kind === "ref") {
        const value = lookup(node.name);
        // Missing inputs contribute zero to arithmetic. Invalid references still report errors.
        return value.value === null &&
          (missing === "zero" || (arithmetic && !value.error))
          ? { value: 0, status: "stale", error: value.error }
          : value;
      }
      const left = evaluate(
        node.kind === "negative" ? node.child : node.left,
        true,
      );
      if (left.value === null) return left;
      if (typeof left.value !== "number")
        return unavailable("Arithmetic requires numeric metrics");
      if (node.kind === "negative") return { ...left, value: -left.value };
      const right = evaluate(node.right, true);
      if (right.value === null) return right;
      if (typeof right.value !== "number")
        return unavailable("Arithmetic requires numeric metrics");
      const value =
        node.op === "+"
          ? left.value + right.value
          : node.op === "-"
            ? left.value - right.value
            : node.op === "*"
              ? left.value * right.value
              : left.value / right.value;
      return Number.isFinite(value)
        ? {
            value,
            status:
              left.status === "fresh" && right.status === "fresh"
                ? "fresh"
                : "stale",
            error: left.error ?? right.error,
          }
        : unavailable("Expression result is not finite");
    };
    return evaluate(compiledExpression(expression));
  } catch (e) {
    return unavailable((e as Error).message);
  }
}
/** One evaluator belongs to a metric store. Only changed dependencies execute a formula. */
export function createVariableEvaluator() {
  const cache = new Map<string, { signature: string; value: VariableValue }>();
  return (
    definitions: VariableDefinition[],
    metrics: Record<string, MetricReading>,
  ): Record<string, VariableValue> => {
    const result: Record<string, VariableValue> = Object.create(null);
    const byName = new Map(
      definitions.map((definition) => [definition.name, definition]),
    );
    for (const name of cache.keys()) if (!byName.has(name)) cache.delete(name);
    const visiting = new Set<string>();
    const lookup = (name: string): VariableValue => {
      if (name.includes(".")) {
        const m = metrics[name];
        return m
          ? { value: m.value, status: m.status, error: null }
          : unavailable(`Unknown metric: ${name}`);
      }
      if (result[name]) return result[name];
      const definition = byName.get(name);
      if (!definition) return unavailable(`Unknown variable: ${name}`);
      if (visiting.has(name)) return unavailable("Variable dependency cycle");
      visiting.add(name);
      let refs: string[];
      try {
        refs = compiledReferences(definition.expression);
      } catch (error) {
        visiting.delete(name);
        return (result[name] = unavailable((error as Error).message));
      }
      const dependencies = new Map(refs.map((ref) => [ref, lookup(ref)]));
      const signature = JSON.stringify([
        definition.expression,
        definition.missing,
        [...dependencies],
      ]);
      const previous = cache.get(name);
      const value =
        previous?.signature === signature
          ? previous.value
          : evaluateExpression(
              definition.expression,
              (ref) => dependencies.get(ref)!,
              definition.missing,
            );
      cache.set(name, { signature, value });
      visiting.delete(name);
      return (result[name] = value);
    };
    for (const definition of definitions) lookup(definition.name);
    return result;
  };
}
export function evaluateVariables(
  definitions: VariableDefinition[],
  metrics: Record<string, MetricReading>,
) {
  return createVariableEvaluator()(definitions, metrics);
}
export function interpolateVariables(
  text: string,
  variables: Record<string, VariableValue>,
  metrics: Record<string, MetricReading> = {},
): string {
  return text.replace(
    /\{\{\s*([a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*)\s*\}\}/g,
    (_, name: string) => {
      const value: MetricValue = name.includes(".")
        ? (metrics[name]?.value ?? null)
        : (variables[name]?.value ?? null);
      return value === null ? "—" : String(value);
    },
  );
}

export function resolveBinding(
  expression: string,
  variables: Record<string, VariableValue>,
  metrics: Record<string, MetricReading>,
  target?: number,
) {
  const result = evaluateExpression(expression, (name) => {
    if (!name.includes(".")) return variables[name] ?? unavailable();
    const metric = metrics[name];
    return metric
      ? { value: metric.value, status: metric.status, error: null }
      : unavailable(`Unknown metric: ${name}`);
  });
  return {
    ...result,
    percent:
      typeof result.value === "number" && target && target > 0
        ? Math.max(0, Math.min(100, (result.value / target) * 100))
        : 0,
  };
}
