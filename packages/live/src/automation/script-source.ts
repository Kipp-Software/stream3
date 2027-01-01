/** Strip-only compilation preserves source lines; the function wrapper adds two. */
export function scriptGuestError(error: unknown, fallback: string): string {
  if (typeof error !== "object" || error === null) return fallback;
  const message =
    "message" in error && typeof error.message === "string"
      ? error.message
      : fallback;
  const stack =
    "stack" in error && typeof error.stack === "string" ? error.stack : "";
  const frames = stack
    .split("\n")
    .filter((line) => line.includes("automation.ts:"))
    .map((line) =>
      line.replace(
        /automation\.ts:(\d+)(?::(\d+))?/g,
        (_match, line: string, column: string | undefined) =>
          `automation.ts:${Math.max(1, Number(line) - 2)}${column ? `:${column}` : ""}`,
      ),
    );
  return [message, ...frames].join("\n").slice(0, 2000);
}
