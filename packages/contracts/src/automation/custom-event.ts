import * as Schema from "effect/Schema";
import type { AutomationRuntimeFields } from "./automation-value";

export const customFieldKinds = [
  "string",
  "number",
  "boolean",
  "null",
  "object",
  "list",
] as const;
export type CustomFieldKind = (typeof customFieldKinds)[number];
// Refining a Record's key drops unmatched entries during decoding. Validate
// the full declaration so a misspelling can never weaken a listener.
const validKey = (key: string) =>
  /^[a-zA-Z][a-zA-Z0-9_]{0,99}$/.test(key) &&
  key !== "name" &&
  !Object.hasOwn(Object.prototype, key);
export const CustomFieldSchema = Schema.Record(
  Schema.String,
  Schema.Literals(customFieldKinds),
).check(
  Schema.makeFilter(
    (fields) =>
      Object.keys(fields).every(validKey) ||
      "Choose a field name beginning with a letter. Use letters, numbers and underscores and avoid reserved names.",
  ),
  Schema.makeFilter(
    (fields) =>
      Object.keys(fields).length <= 32 || "Declare up to 32 event fields.",
  ),
);
export const CustomEventDraftSchema = Schema.Struct({
  name: Schema.String.check(Schema.isMaxLength(100)),
  fields: CustomFieldSchema,
});
export const CustomEventSchema = Schema.Struct({
  name: Schema.String.check(
    Schema.isBetweenLength(1, 100),
    Schema.makeFilter((name) => !!name.trim() && !name.includes("{{")),
  ),
  fields: CustomFieldSchema,
});
export type CustomEventDeclaration = typeof CustomEventSchema.Type;

export function customFieldKind(
  value: AutomationRuntimeFields[string],
): CustomFieldKind {
  if (value === null) return "null";
  if (Array.isArray(value)) return "list";
  if (typeof value === "number") return "number";
  if (typeof value === "boolean") return "boolean";
  return typeof value === "string" ? "string" : "object";
}
export function acceptsCustomFields(
  expected: CustomEventDeclaration["fields"],
  fields: AutomationRuntimeFields,
) {
  return Object.entries(expected).every(
    ([name, type]) =>
      Object.hasOwn(fields, name) && customFieldKind(fields[name]) === type,
  );
}
export function matchesCustomEvent(
  contract: CustomEventDeclaration,
  fields: AutomationRuntimeFields,
) {
  return (
    fields.name === contract.name &&
    acceptsCustomFields(contract.fields, fields)
  );
}
