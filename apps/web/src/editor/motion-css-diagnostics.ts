import type { Diagnostic } from "@codemirror/lint";

export function motionCssDiagnostic(error: unknown, text: string): Diagnostic {
  const e = error as Error & {
    from?: number;
    to?: number;
    line?: number;
    column?: number;
    endLine?: number;
    endColumn?: number;
    reason?: string;
  };
  const offset = (line = 1, column = 1) =>
    text
      .split("\n")
      .slice(0, line - 1)
      .reduce((n, l) => n + l.length + 1, 0) +
    column -
    1;
  const position = e.from ?? offset(e.line, e.column);
  // At EOF, mark the last character so an unfinished block still has a visible underline.
  const from = Math.max(0, Math.min(position, Math.max(0, text.length - 1)));
  const end =
    e.to ?? (e.endLine ? offset(e.endLine, e.endColumn) : position + 1);
  return {
    from,
    to: Math.min(text.length, Math.max(from + 1, end)),
    severity: "error",
    message: e.reason ?? e.message,
  };
}
