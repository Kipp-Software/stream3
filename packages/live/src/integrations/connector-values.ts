import { RequestError } from "@stream3/workflows/errors";
export function invalid(): never {
  throw new RequestError(
    "Unexpected response from the connected service.",
    502,
  );
}
export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return invalid();
  return value as Record<string, unknown>;
}
export function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : invalid();
}
export function text(value: unknown, max = 200) {
  return typeof value === "string" && value.length <= max ? value : invalid();
}
export function id(value: unknown) {
  return (
    text(
      typeof value === "number" && Number.isSafeInteger(value)
        ? String(value)
        : value,
    ) || invalid()
  );
}
export function flag(value: unknown) {
  return typeof value === "boolean" ? value : invalid();
}
export function count(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : invalid();
}
