import {
  isAutomationValue,
  type AutomationRuntimeFields,
  type AutomationValue,
} from "@stream3/contracts";
export type ValueKind =
  | "string"
  | "number"
  | "boolean"
  | "null"
  | "array"
  | "object";
export type ValueEditor = {
  key: string;
  text: string;
  kind: ValueKind;
  baseline:
    | { exists: false; value: null }
    | { exists: true; value: AutomationValue };
};
export const newValueEditor = (): ValueEditor => ({
  key: "",
  text: "",
  kind: "string",
  baseline: { exists: false, value: null },
});
export function editValue(
  key: string,
  values: AutomationRuntimeFields,
): ValueEditor {
  const value = values[key];
  if (!Object.hasOwn(values, key)) return { ...newValueEditor(), key };
  return {
    key,
    text:
      value === null
        ? ""
        : typeof value === "object"
          ? JSON.stringify(value, null, 2)
          : String(value),
    kind:
      value === null
        ? "null"
        : Array.isArray(value)
          ? "array"
          : (typeof value as Exclude<ValueKind, "null" | "array">),
    baseline: { exists: true, value },
  };
}
export function parseValueEditor(
  editor: ValueEditor,
):
  | { type: "valid"; value: AutomationValue }
  | { type: "invalid"; message: string } {
  if (!/^[a-z][a-z0-9_]{0,59}$/.test(editor.key))
    return {
      type: "invalid",
      message:
        "Start the key with a lowercase letter; use up to 60 letters, numbers or underscores.",
    };
  switch (editor.kind) {
    case "array":
    case "object": {
      try {
        const value: unknown = JSON.parse(editor.text);
        if (
          !isAutomationValue(value) ||
          value === null ||
          typeof value !== "object" ||
          Array.isArray(value) !== (editor.kind === "array")
        )
          return {
            type: "invalid",
            message:
              "Enter a bounded JSON " +
              editor.kind +
              " (64 KiB, 4 levels, 100 items, 64 object keys).",
          };
        return { type: "valid", value };
      } catch {
        return {
          type: "invalid",
          message: "Enter valid JSON; your unfinished edit has been kept.",
        };
      }
    }
    case "null":
      return { type: "valid", value: null };
    case "boolean":
      return { type: "valid", value: editor.text === "true" };
    case "string":
      return isAutomationValue(editor.text)
        ? { type: "valid", value: editor.text }
        : { type: "invalid", message: "Text exceeds the runtime value limit." };
    case "number":
      return editor.text.trim() && Number.isFinite(Number(editor.text))
        ? { type: "valid", value: Number(editor.text) }
        : { type: "invalid", message: "Enter a finite number." };
  }
}

/** A response belongs to one mounted client session; invalidation fences late promises. */
export function createValueRequestFence() {
  let revision = 0;
  return {
    invalidate: () => {
      revision++;
    },
    capture: () => {
      const expected = revision;
      return () => expected === revision;
    },
  };
}

export function displayStoredValue(value: AutomationValue): string {
  return value !== null && typeof value === "object"
    ? JSON.stringify(value)
    : value === null
      ? "null"
      : String(value);
}
