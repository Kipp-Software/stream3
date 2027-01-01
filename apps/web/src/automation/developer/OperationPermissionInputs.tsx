import { useState } from "react";
import * as Schema from "effect/Schema";
import {
  AutomationValueSchema,
  developerOperationFields,
  missingGrantInput,
  type DeveloperOperationId,
  type JsonValue,
} from "@stream3/contracts";
import { Field, Input } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { Button } from "../../ui/Button";
import { Section } from "../../ui/Section";
import { Text } from "../../ui/Text";

type ValueKind = "text" | "json";
/** Show the same required inputs as the grant validator. */
export function OperationPermissionInputs({
  operation,
  inputs,
  onChange,
  disabled = false,
}: {
  operation: DeveloperOperationId;
  inputs?: Readonly<Record<string, JsonValue>>;
  onChange: (inputs: Readonly<Record<string, JsonValue>> | undefined) => void;
  disabled?: boolean;
}) {
  const fields: readonly string[] = developerOperationFields[operation];
  const limitCount = Object.keys(inputs ?? {}).length;
  const missing = missingGrantInput({ id: operation, inputs }, "developer");
  const [field, setField] = useState<string>(missing ?? fields[0] ?? "");
  const [kind, setKind] = useState<ValueKind>("text");
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  if (!fields.length) return null;
  return (
    <Section
      title={`Limit inputs for ${operation}`}
      open={!!missing}
      hint={
        missing
          ? `Needs ${missing}`
          : limitCount
            ? `${limitCount} ${limitCount === 1 ? "limit" : "limits"}`
            : "All inputs"
      }
    >
      <Text size="small" tone="muted">
        {missing && `Set an exact text value for ${missing}. `}
        Every input limit must match.
        {fields.some((key) => /path|url|directory|file/i.test(key)) &&
          " Limits on paths and URLs still allow redirects and filesystem links."}
      </Text>
      {Object.entries(inputs ?? {}).map(([name, entry]) => (
        <div key={name}>
          <Text size="small">
            {name}: {JSON.stringify(entry)}
          </Text>{" "}
          <Button
            size="small"
            disabled={disabled}
            onClick={() => {
              const remaining = Object.fromEntries(
                Object.entries(inputs ?? {}).filter(([key]) => key !== name),
              );
              onChange(Object.keys(remaining).length ? remaining : undefined);
              setField(name);
              setKind("text");
              setValue("");
              setError("");
            }}
          >
            Remove {name} limit
          </Button>
        </div>
      ))}
      <Field label="Input field">
        <Select
          value={field}
          options={fields.map((value) => ({ value, label: value }))}
          onValueChange={setField}
          disabled={disabled}
        />
      </Field>
      <Field label="Value format">
        <Select
          value={kind}
          options={[
            { value: "text", label: "Text" },
            { value: "json", label: "JSON value" },
          ]}
          onValueChange={(value) => setKind(value as ValueKind)}
          disabled={disabled}
        />
      </Field>
      <Field label="Required value">
        <Input
          value={value}
          onChange={(event) => setValue(event.target.value)}
          disabled={disabled}
        />
      </Field>
      {error && (
        <Text tone="danger" role="alert">
          {error}
        </Text>
      )}
      <Button
        size="small"
        disabled={
          disabled ||
          !field ||
          (field === missing && !value.trim()) ||
          (limitCount >= 16 && !Object.hasOwn(inputs ?? {}, field))
        }
        onClick={() => {
          try {
            const parsed = Schema.decodeUnknownSync(AutomationValueSchema)(
              kind === "text" ? value : JSON.parse(value),
            );
            if (
              field === missing &&
              (typeof parsed !== "string" || !parsed.trim())
            ) {
              setError(`Enter a nonempty text value for ${field}.`);
              return;
            }
            const next = { ...inputs, [field]: parsed };
            onChange(next);
            const required = missingGrantInput(
              { id: operation, inputs: next },
              "developer",
            );
            if (required) {
              setField(required);
              setKind("text");
              setValue("");
            }
            setError("");
          } catch {
            setError("Enter a valid, bounded JSON value or choose Text.");
          }
        }}
      >
        Apply input limit
      </Button>
    </Section>
  );
}
