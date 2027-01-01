import type { OverlayLayer } from "@stream3/contracts";

/** Clearing the expression restores static content. */
export function variableBindingPatch(
  layer: OverlayLayer,
  expression: string,
  target?: number,
): Pick<Partial<OverlayLayer>, "binding"> {
  return {
    binding: expression.trim()
      ? {
          expression,
          target: target ?? layer.binding?.target ?? 100,
        }
      : undefined,
  };
}

/** Variable clicks join complete terms with +, or replace the selected term. */
export function insertExpressionToken(
  expression: string,
  token: string,
  start = expression.length,
  end = start,
) {
  start = Math.max(0, Math.min(start, expression.length));
  end = Math.max(start, Math.min(end, expression.length));
  const operator = ["+", "-", "*", "/", "(", ")"].includes(token);
  if (!operator && start === end) {
    // Clicking a variable while the cursor is inside a term replaces that term.
    for (const match of expression.matchAll(
      /[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*|\d+(?:\.\d+)?/g,
    )) {
      if (match.index! < start && start < match.index! + match[0].length) {
        start = match.index!;
        end = start + match[0].length;
        break;
      }
    }
  }
  const before = expression.slice(0, start).trimEnd();
  const after = expression.slice(end).trimStart();
  const leftValue = /[a-z0-9_.)]$/.test(before);
  const rightValue = /^[a-z0-9_(.]/.test(after);
  const prefix =
    !operator && leftValue
      ? " + "
      : token === "(" && leftValue
        ? " * "
        : before && !before.endsWith("(") && token !== ")"
          ? " "
          : "";
  const suffix =
    !operator && rightValue
      ? " + "
      : token === ")" && rightValue
        ? " * "
        : after && token !== "("
          ? " "
          : "";
  const text = before + prefix + token + suffix + after;
  return { text, cursor: before.length + prefix.length + token.length };
}
