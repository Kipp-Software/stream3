import {
  ExpressionError,
  expressionTokens,
  parseExpression,
  metricKeyPattern,
  type MetricsSnapshot,
  type VariableDefinition,
} from "@stream3/contracts";

export type Reference = {
  name: string;
  kind: "metric" | "variable" | "local";
  detail: string;
};
export type ReferenceDiagnostic = { from: number; to: number; message: string };
export type ReferenceMode =
  | "expression"
  | "template"
  | "automation-template"
  | "field";
const catalogs = new WeakMap<
  readonly Reference[],
  { workspace: Set<string>; locals: Set<string> }
>();
export function referenceCatalog(
  snapshot?: MetricsSnapshot,
  definitions: readonly VariableDefinition[] = snapshot?.definitions ?? [],
  locals: readonly string[] = [],
): Reference[] {
  return [
    ...Object.values(snapshot?.metrics ?? {}).map((metric): Reference => ({
      name: metric.key,
      kind: "metric",
      detail: metric.type,
    })),
    ...definitions.map((variable): Reference => ({
      name: variable.name,
      kind: "variable",
      detail: variable.expression,
    })),
    ...locals.map((name): Reference => ({
      name,
      kind: "local",
      detail: "Content variable",
    })),
  ].sort((a, b) => a.name.localeCompare(b.name));
}
export function referenceDiagnostics(
  text: string,
  mode: ReferenceMode,
  catalog: readonly Reference[],
  definitions: readonly VariableDefinition[] = [],
  ownName?: string,
): ReferenceDiagnostic[] {
  let names = catalogs.get(catalog);
  if (!names) {
    names = {
      workspace: new Set(
        catalog.filter((ref) => ref.kind !== "local").map((ref) => ref.name),
      ),
      locals: new Set(
        catalog.filter((ref) => ref.kind === "local").map((ref) => ref.name),
      ),
    };
    catalogs.set(catalog, names);
  }
  const { workspace, locals } = names;
  const results: ReferenceDiagnostic[] = [];
  const cycle = (name: string, visited = new Set<string>()): boolean => {
    if (!ownName) return false;
    if (name === ownName) return true;
    if (visited.has(name)) return false;
    visited.add(name);
    const definition = definitions.find((item) => item.name === name);
    return (
      !!definition &&
      expressionTokens(definition.expression).some(
        (token) =>
          metricKeyPattern.test(token.text) && cycle(token.text, visited),
      )
    );
  };
  if (mode === "field") {
    if (!catalog.some((ref) => ref.name === text))
      results.push({
        from: 0,
        to: text.length,
        message: "Choose an available field, global value, metric or variable",
      });
  } else if (mode === "expression") {
    try {
      parseExpression(text);
    } catch (error) {
      results.push(
        error instanceof ExpressionError
          ? { from: error.from, to: error.to, message: error.message }
          : { from: 0, to: text.length, message: (error as Error).message },
      );
    }
    for (const token of expressionTokens(text)) {
      if (
        !metricKeyPattern.test(token.text) &&
        !/^(\d+(\.\d+)?|\.\d+)$/.test(token.text) &&
        !["+", "-", "*", "/", "(", ")"].includes(token.text)
      ) {
        if (
          !results.some(
            (error) => error.from === token.from && error.to === token.to,
          )
        )
          results.push({
            ...token,
            message: `Invalid expression token: ${token.text}`,
          });
      }
      if (!metricKeyPattern.test(token.text)) continue;
      if (!workspace.has(token.text))
        results.push({
          ...token,
          message: `Unknown ${token.text.includes(".") ? "metric" : "variable"}: ${token.text}`,
        });
      else if (cycle(token.text))
        results.push({
          ...token,
          message: "Variables cannot contain dependency cycles",
        });
    }
  } else {
    for (const match of text.matchAll(
      /\{\{([^{}]*)(\}\}|$)|(?<!\{)\{([^{}]*)(\}|$)/g,
    )) {
      const double = match[1] !== undefined;
      if (mode === "automation-template" && !double) continue;
      const inner = double ? match[1] : match[3];
      const rawName = (double ? inner : inner.split("|")[0]).trim();
      let name =
        mode === "automation-template" ? rawName.replace(/^!\s*/, "") : rawName;
      let quoted = false;
      if (mode === "automation-template" && name.startsWith("[")) {
        try {
          const decoded: unknown = JSON.parse(name);
          if (
            Array.isArray(decoded) &&
            decoded.length === 1 &&
            typeof decoded[0] === "string"
          ) {
            name = decoded[0];
            quoted = true;
          }
        } catch {
          /* Malformed quoted names receive the ordinary syntax diagnostic. */
        }
      }
      const from = match.index! + (double ? 2 : 1) + inner.indexOf(rawName);
      const to = from + name.length;
      let message = "";
      if (
        !quoted &&
        !(mode === "automation-template"
          ? /^[\w.]+$/.test(name)
          : metricKeyPattern.test(name))
      )
        message =
          mode === "automation-template"
            ? "Use a variable name"
            : "Use a metric or variable name";
      else if (!(double ? workspace : locals).has(name))
        message = `Unknown ${mode === "automation-template" ? "variable" : double ? "metric or variable" : "content variable"}: ${name}`;
      else if (!(double ? match[2] : match[4]))
        message = "Close the variable’s braces";
      if (message) results.push({ from, to: Math.max(from, to), message });
    }
  }
  return results;
}

export type ReferenceCompletion = {
  text: string;
  cursor: number;
  from: number;
  to: number;
  query: string;
  mode: ReferenceMode;
  braces: number;
  items: Reference[];
  index: number;
};
export function completeReference(
  text: string,
  cursor: number,
  mode: ReferenceMode,
  catalog: readonly Reference[],
  explicit = false,
): ReferenceCompletion | null {
  const before = text.slice(0, cursor);
  const match =
    mode !== "expression" && mode !== "field"
      ? before.match(
          mode === "automation-template"
            ? /(\{\{?)\s*!?\s*([a-zA-Z_][a-zA-Z0-9_.]*|)$/
            : /(\{\{?)\s*([a-zA-Z_][a-zA-Z0-9_.]*|)$/,
        )
      : before.match(/([a-zA-Z_][a-zA-Z0-9_.]*)$/);
  if (!match && !(explicit && (mode === "expression" || mode === "field")))
    return null;
  const query =
    match?.[mode !== "expression" && mode !== "field" ? 2 : 1] ?? "";
  const braces =
    mode !== "expression" && mode !== "field" ? match![1].length : 0;
  const from = braces ? cursor - match![0].length : cursor - query.length;
  let to =
    cursor + (text.slice(cursor).match(/^[a-zA-Z0-9_.]*/)?.[0].length ?? 0);
  if (braces)
    to +=
      text.slice(to).match(braces === 2 ? /^\s*\}\}/ : /^\s*\}/)?.[0].length ??
      0;
  const items = catalog
    .filter(
      (ref) =>
        ((mode !== "expression" && mode !== "field") || ref.kind !== "local") &&
        (braces !== 2 || ref.kind !== "local") &&
        ref.name.toLowerCase().includes(query.toLowerCase()),
    )
    .sort(
      (a, b) =>
        // With only an opening brace, keep reusable variables visible before the larger metric list.
        (mode !== "expression" && mode !== "field" && !query
          ? Number(a.kind === "metric") - Number(b.kind === "metric")
          : 0) ||
        Number(b.name.startsWith(query)) - Number(a.name.startsWith(query)) ||
        a.name.localeCompare(b.name),
    );
  if (
    !items.length ||
    (!explicit &&
      mode === "expression" &&
      items.length === 1 &&
      items[0].name === query)
  )
    return null;
  return { text, cursor, from, to, query, mode, braces, items, index: -1 };
}
export function referenceReplacement(
  session: ReferenceCompletion,
  index: number,
  confirm = false,
) {
  const ref = session.items[index];
  const braces =
    session.mode !== "expression" && session.mode !== "field"
      ? ref.kind === "local"
        ? 1
        : 2
      : 0;
  const required =
    session.mode === "automation-template" &&
    /^\{\{\s*!/.test(session.text.slice(session.from, session.cursor));
  const name =
    session.mode === "automation-template" && !/^[\w.]+$/.test(ref.name)
      ? JSON.stringify([ref.name])
      : ref.name;
  const token =
    "{".repeat(braces) + (required ? "!" : "") + name + "}".repeat(braces);
  const suffix = session.text.slice(session.to);
  const space =
    confirm &&
    session.mode !== "automation-template" &&
    session.mode !== "field" &&
    !/^\s/.test(suffix)
      ? " "
      : "";
  return {
    text: session.text.slice(0, session.from) + token + space + suffix,
    cursor:
      session.from +
      (confirm
        ? token.length + (space || (suffix.startsWith(" ") ? " " : "")).length
        : braces + (required ? 1 : 0) + name.length),
  };
}
/** Preview is separate from the typed draft; Backspace always edits the original query. */
export function referenceBackspace(session: ReferenceCompletion) {
  return {
    text:
      session.text.slice(0, Math.max(0, session.cursor - 1)) +
      session.text.slice(session.cursor),
    cursor: Math.max(0, session.cursor - 1),
  };
}
