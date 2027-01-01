import {
  bindingInput,
  bindingPattern,
  bindableFields,
  type AutomationStep,
  type StepBinding,
} from "@stream3/contracts";

import { NumberField } from "../../ui/NumberField";
import { Section } from "../../ui/Section";
import { Field } from "../../ui/Field";
import { Button } from "../../ui/Button";
import { CheckboxField } from "../../ui/Checkbox";
import { Select } from "../../ui/Select";
import { Text } from "../../ui/Text";
import { useRef } from "react";

type OperationStep = Extract<
  AutomationStep,
  { bindings?: readonly StepBinding[] }
>;
const label = (key: string) =>
  key
    .replaceAll(".", " ")
    .replace(/([A-Z])/g, " $1")
    .replace(/^./, (s) => s.toUpperCase())
    .replace(/ Id(s?)$/, " ID$1");
// Required text inputs may still be blank in a draft when the author
// binds them. Retain existing values. Clear a synthesized reference on removal.
function withBoundInputs(
  operation: OperationStep["operation"],
  previous: readonly StepBinding[],
  bindings: readonly StepBinding[],
) {
  const fields: Record<string, unknown> = { ...operation };
  // Leave the saved discriminant and all unbound siblings intact.
  function input(field: string, from: string) {
    const [parent, child] = field.split(".");
    let owner = fields;
    if (child) {
      const group = fields[parent];
      if (!group || typeof group !== "object" || !Object.hasOwn(group, child))
        return;
      owner = { ...group };
      fields[parent] = owner;
    }
    const key = child ?? parent;
    const value = owner[key];
    const expression =
      field === "stepId" || field === "triggerId"
        ? "bound-reference"
        : field === "expectedSelection"
          ? "0".repeat(64)
          : "{{" + from + "}}";
    return { owner, key, value, expression };
  }
  for (const { field, from } of previous) {
    const target = input(field, from);
    if (!target) continue;
    const { owner, key, value, expression } = target;
    if (value === expression) owner[key] = "";
    if (
      field === "userIds" &&
      Array.isArray(value) &&
      value.length === 1 &&
      value[0] === expression
    )
      owner[key] = [""];
  }
  for (const { field, from } of bindings) {
    const target = input(field, from);
    if (!target) continue;
    const { owner, key, value, expression } = target;
    if (
      field === "userIds" &&
      Array.isArray(value) &&
      value.every((id) => typeof id === "string" && !id.trim())
    )
      owner[key] = [expression];
    if (typeof value === "string" && value === "" && field !== "cursor")
      owner[key] = expression;
  }
  return fields;
}
export function ResultBindings({
  step,
  variables,
  change,
}: {
  step: OperationStep;
  variables: readonly string[];
  change: (step: AutomationStep) => void;
}) {
  const add = useRef<HTMLButtonElement>(null);
  const fields = bindableFields(step);
  const inputs = variables.filter((x) =>
    /^(result\.[a-z][a-z0-9_]*|local)\.[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+|\[0\])*$/.test(
      x,
    ),
  );
  const rows = step.bindings ?? [];
  const unused = fields.filter((f) => !rows.some((b) => b.field === f));
  if (!rows.length && (!fields.length || !inputs.length)) return null;
  const update = (bindings: StepBinding[]) => {
    const next = bindings.length ? bindings : undefined;
    const operation = withBoundInputs(step.operation, rows, bindings);
    change({ ...step, operation, bindings: next } as AutomationStep);
  };
  return (
    <Section title="Use earlier results" open={rows.length > 0}>
      <Text size="small" tone="muted">
        Each result replaces the input above when this step runs. A missing
        value stops the step.
      </Text>
      {rows.map((b, index) => {
        const patch = (value: Partial<StepBinding>) =>
          update(
            rows.map((row, i) => (i === index ? { ...row, ...value } : row)),
          );
        const available = inputs.some(
          (path) => bindingPattern(path) === bindingPattern(b.from),
        );
        const target = bindingInput(step, b.field);
        return (
          <div key={index}>
            <Field layout="row" label="Input to replace">
              <Select
                value={b.field}
                options={[b.field, ...unused].map((f) => ({
                  value: f,
                  label: label(f),
                }))}
                onValueChange={(field) =>
                  patch({
                    field,
                    missing: bindingInput(step, field).optional
                      ? b.missing
                      : undefined,
                  })
                }
              />
            </Field>
            <Field layout="row" label="Earlier value">
              <Select
                value={b.from}
                options={(inputs.includes(b.from)
                  ? inputs
                  : [b.from, ...inputs]
                ).map((from) => ({ value: from, label: from }))}
                onValueChange={(from) => patch({ from })}
              />
            </Field>
            {Array.from(b.from.matchAll(/\[(\d+)\]/g), ([, n], position) => (
              <NumberField
                key={position}
                label={"List index " + (position + 1)}
                title="Zero selects the first item"
                value={Number(n)}
                min={0}
                max={99999}
                step={1}
                unit=""
                change={(index) => {
                  let at = 0;
                  patch({
                    from: b.from.replace(/\[\d+\]/g, (key) =>
                      at++ === position ? "[" + index + "]" : key,
                    ),
                  });
                }}
              />
            ))}
            {(!available || !fields.includes(b.field)) && (
              <Text role="alert" size="small">
                Choose an available input and earlier result.
              </Text>
            )}
            {target.kind !== "any" && (
              <Text size="small" tone="muted">
                {label(b.field)} expects a {target.kind} value.
              </Text>
            )}
            {target.optional && (
              <CheckboxField
                label="Omit if missing"
                checked={b.missing === "omit"}
                onCheckedChange={(skip) =>
                  patch({ missing: skip ? "omit" : undefined })
                }
              />
            )}
            <Button
              onClick={() => {
                update(rows.filter((_, i) => i !== index));
                add.current?.focus();
              }}
            >
              Remove {label(b.field)}
            </Button>
          </div>
        );
      })}
      <Button
        ref={add}
        disabled={!unused.length || !inputs.length || rows.length >= 16}
        onClick={() => {
          const field = unused[0]!;
          const suffix =
            field === "expectedRevision"
              ? "revision"
              : field === "expectedSelection"
                ? "selection"
                : field.split(".").at(-1);
          const from =
            inputs.find((v) => v.endsWith("." + suffix)) ?? inputs[0]!;
          update([...rows, { field, from }]);
        }}
      >
        Bind input
      </Button>
    </Section>
  );
}
