/** Support evidence excludes credentials, URL credentials/query strings and local home paths. */
export function redactDiagnostic(value: string) {
  return value
    .replace(
      /((?:access[_-]?token|refresh[_-]?token|authorization|password|secret|client[_-]?secret|api[_-]?key|token)["']?\s*[=:]\s*)(?:"(?:\\(?:[\s\S]|$)|[^"\\])*(?:"|$)|'(?:\\(?:[\s\S]|$)|[^'\\])*(?:'|$))/gi,
      '$1"[redacted]"',
    )
    .replace(/\b(Bearer|OAuth)\s+[^\s,;"']+/gi, "$1 [redacted]")
    .replace(
      /((?:access[_-]?token|refresh[_-]?token|authorization|password|secret|client[_-]?secret|api[_-]?key|token)["']?\s*[=:]\s*["']?)[^\s,"';&}]+/gi,
      "$1[redacted]",
    )
    .replace(/(?:https?|wss?):\/\/[^\s<>"']+/gi, (text) => {
      try {
        const url = new URL(text);
        url.username = "";
        url.password = "";
        url.search = "";
        url.hash = "";
        // Opaque public renderer/control paths can themselves be capabilities.
        return `${url.origin}/[path omitted]`;
      } catch {
        return "[url omitted]";
      }
    })
    .replace(/(?:\/Users\/|\/home\/|[A-Z]:\\Users\\)[^\s/\\]+/gi, "[home]");
}

/** Preserve JSON structure while redacting values; never run string substitutions on serialized JSON. */
export function redactDiagnosticValue(value: unknown, depth = 0): unknown {
  if (depth > 12) return "[depth limit]";
  if (typeof value === "string") return redactDiagnostic(value.slice(0, 65536));
  if (Array.isArray(value))
    return value
      .slice(0, 256)
      .map((item) => redactDiagnosticValue(item, depth + 1));
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .slice(0, 64)
        .map(([key, item]) => [
          key,
          /token|password|secret|authorization|api[_-]?key|credential/i.test(
            key,
          )
            ? "[redacted]"
            : redactDiagnosticValue(item, depth + 1),
        ]),
    );
  return value;
}
