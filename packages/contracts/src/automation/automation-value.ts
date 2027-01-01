import * as Schema from "effect/Schema";
const originId = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(100),
);
/** Proof of local pairing is separate from untrusted fields and provider identity. */
export const CompanionOriginSchema = Schema.Struct({
  installationId: originId,
  actionId: originId,
});
/** Expected failures caused by authored values, not execution defects. */
export class AutomationValueError extends Error {}
export type AutomationValue =
  | string
  | number
  | boolean
  | null
  | AutomationValue[]
  | { [key: string]: AutomationValue };
export const automationRuntimeTextLimits = {
  codePoints: 10000,
  codeUnits: 20000,
} as const;
export function isAutomationRuntimeText(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    value.length > automationRuntimeTextLimits.codeUnits
  )
    return false;
  let count = 0;
  const characters = value[Symbol.iterator]();
  while (!characters.next().done)
    if (++count > automationRuntimeTextLimits.codePoints) return false;
  return true;
}
export function assertAutomationRuntimeText(value: string): string {
  if (!isAutomationRuntimeText(value))
    throw new AutomationValueError(
      "Runtime text exceeds 10,000 Unicode characters",
    );
  return value;
}
/** Refuse expansion before constructing more than the bounded UTF-16 output. */
export function joinAutomationRuntimeText(parts: Iterable<string>): string {
  const chunks: string[] = [];
  let units = 0;
  for (const part of parts) {
    units += part.length;
    if (units > automationRuntimeTextLimits.codeUnits)
      throw new AutomationValueError(
        "Runtime text exceeds 10,000 Unicode characters",
      );
    if (part) chunks.push(part);
  }
  return assertAutomationRuntimeText(chunks.join(""));
}
export const AutomationRuntimeTextSchema = Schema.declare(
  isAutomationRuntimeText,
);
const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder("utf-8", { ignoreBOM: true });
/** Native URI-component policy: replace isolated surrogates before encoding. */
export function encodeAutomationText(value: string): string {
  return encodeURIComponent(utf8Decoder.decode(utf8Encoder.encode(value)));
}
/** Native regex-literal policy; source-specific escaping remains separate. */
export function escapeAutomationRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
export const automationValueLimits = {
  depth: 4,
  items: 100,
  keys: 64,
  nodes: 512,
  bytes: 65536,
} as const;
export function isAutomationJson(
  value: unknown,
  maximumDepth: number,
): value is AutomationValue {
  let nodes = 0;
  const visit = (entry: unknown, depth: number): boolean => {
    if (++nodes > automationValueLimits.nodes || depth > maximumDepth)
      return false;
    if (entry === null || typeof entry === "boolean") return true;
    if (typeof entry === "string") return isAutomationRuntimeText(entry);
    if (typeof entry === "number") return Number.isFinite(entry);
    if (Array.isArray(entry)) {
      if (entry.length > automationValueLimits.items) return false;
      for (let index = 0; index < entry.length; index++)
        if (!visit(entry[index], depth + 1)) return false;
      return true;
    }
    if (
      typeof entry !== "object" ||
      (Object.getPrototypeOf(entry) !== Object.prototype &&
        Object.getPrototypeOf(entry) !== null)
    )
      return false;
    const entries = Object.entries(entry);
    return (
      entries.length <= automationValueLimits.keys &&
      entries.every(
        ([key, item]) => key.length <= 100 && visit(item, depth + 1),
      )
    );
  };
  return (
    visit(value, 0) &&
    new TextEncoder().encode(JSON.stringify(value)).byteLength <=
      automationValueLimits.bytes
  );
}
export function isAutomationValue(value: unknown): value is AutomationValue {
  return isAutomationJson(value, automationValueLimits.depth);
}
export const AutomationValueSchema = Schema.declare(isAutomationValue);
/** Operation envelopes are not persisted values. Each operation validates its domain payload after this bounded transport check. */
export const AutomationOperationArgumentsSchema = Schema.Record(
  Schema.String.check(Schema.isMaxLength(100)),
  Schema.declare((value: unknown): value is AutomationValue =>
    isAutomationJson(value, 12),
  ),
).check(
  Schema.makeFilter(
    (value) =>
      (Object.keys(value).length <= 64 &&
        new TextEncoder().encode(JSON.stringify(value)).length <= 262144) ||
      "Operation arguments exceed 256 KiB or 64 fields",
  ),
);
export const AutomationRuntimeFieldsSchema = Schema.Record(
  Schema.String.check(Schema.isMaxLength(100)),
  AutomationValueSchema,
).check(
  Schema.makeFilter(
    (value) =>
      (Object.keys(value).length <= 64 &&
        new TextEncoder().encode(JSON.stringify(value)).byteLength <= 262144) ||
      "Use at most 64 fields and 256 KiB",
  ),
);
export type AutomationRuntimeFields = Schema.Schema.Type<
  typeof AutomationRuntimeFieldsSchema
>;
export function isAutomationScalar(
  value: AutomationValue,
): value is string | number | boolean | null {
  return value === null || typeof value !== "object";
}

/** JSON objects compare by members, independently of insertion order. */
export function equalAutomationValues(
  a: AutomationValue | undefined,
  b: AutomationValue | undefined,
): boolean {
  if (a === b) return true;
  if (a == null || b == null || typeof a !== "object" || typeof b !== "object")
    return false;
  if (Array.isArray(a) || Array.isArray(b))
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((item, index) => equalAutomationValues(item, b[index]))
    );
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every(
      (key) => Object.hasOwn(b, key) && equalAutomationValues(a[key], b[key]),
    )
  );
}
