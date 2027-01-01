import {
  resolveActionArguments,
  type ActionArguments,
  type AutomationRuntimeFields,
  type AutomationValue,
} from "@stream3/contracts";
import { Button } from "../../ui/Button";
import { Field, Input, Textarea } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { Text } from "../../ui/Text";

type Entries = Readonly<Record<string, string>>;
type ArgumentsResult =
  | { ok: true; values?: AutomationRuntimeFields }
  | { ok: false; error: string };

export function readArgumentInputs(
  schema: ActionArguments | undefined,
  entries: Entries = {},
): ArgumentsResult {
  if (!schema || !Object.keys(schema).length) return { ok: true };
  const values: Record<string, AutomationValue> = {};
  for (const [key, { type }] of Object.entries(schema)) {
    if (!Object.hasOwn(entries, key)) continue;
    const text = entries[key];
    try {
      values[key] = type === "string" ? text : JSON.parse(text);
    } catch {
      return {
        ok: false,
        error:
          "Enter a valid " +
          (type === "json" ? "JSON value" : type) +
          " for " +
          key +
          ".",
      };
    }
  }
  try {
    resolveActionArguments(schema, values);
    return { ok: true, values };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "Check the action arguments.",
    };
  }
}

/** Keep partially typed input separate from the event sample and apply defaults in Live. */
export function ActionArgumentInputs({
  schema,
  entries = {},
  change,
}: {
  schema: ActionArguments;
  entries?: Entries;
  change: (next: Entries) => void;
}) {
  return (
    <>
      <Text size="small">Action arguments for Preview and Run live</Text>
      {Object.entries(schema).map(([key, field]) => {
        const supplied = Object.hasOwn(entries, key);
        const value = supplied ? entries[key] : "";
        const fallback =
          field.default === undefined
            ? field.required
              ? "Required"
              : "Optional"
            : "Default " + JSON.stringify(field.default);
        const update = (text: string) => change({ ...entries, [key]: text });
        const reset = () =>
          change(
            Object.fromEntries(
              Object.entries(entries).filter(([name]) => name !== key),
            ),
          );
        return (
          <div key={key}>
            <Field
              label={
                key + " · " + field.type + (field.required ? " · Required" : "")
              }
            >
              {field.type === "boolean" ? (
                <Select
                  value={value}
                  onValueChange={(text) => (text ? update(text) : reset())}
                  options={[
                    { value: "", label: fallback },
                    { value: "true", label: "True" },
                    { value: "false", label: "False" },
                  ]}
                />
              ) : field.type === "json" ? (
                <Textarea
                  rows={3}
                  value={value}
                  placeholder={fallback}
                  onChange={(event) => update(event.target.value)}
                />
              ) : (
                <Input
                  value={value}
                  inputMode={field.type === "number" ? "decimal" : "text"}
                  placeholder={fallback}
                  onChange={(event) => update(event.target.value)}
                />
              )}
            </Field>
            {supplied && field.type !== "boolean" && (
              <Button size="small" variant="quiet" onClick={reset}>
                Reset {key}
              </Button>
            )}
          </div>
        );
      })}
    </>
  );
}
