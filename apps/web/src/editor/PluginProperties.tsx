import { useState } from "react";
import {
  validateCommunitySetting,
  type PluginManifest,
  type PluginComponent,
} from "@stream3/contracts";
import { Field, Input } from "../ui/Field";
import { CheckboxField } from "../ui/Checkbox";
import { Select } from "../ui/Select";
import { NumberField } from "../ui/NumberField";
import { Text } from "../ui/Text";

type Property = NonNullable<PluginComponent["properties"]>[number];
function PropertyInput({
  field,
  value,
  change,
  disabled,
}: {
  field: Property;
  value?: string | boolean | number;
  change: (next: string | boolean | number) => void;
  disabled: boolean;
}) {
  const [invalid, setInvalid] = useState<string | null>(null);
  const label = field.label;
  switch (field.type) {
    case "boolean":
      return (
        <CheckboxField
          label={label}
          checked={value === true}
          disabled={disabled}
          onCheckedChange={change}
        />
      );
    case "choice":
      return (
        <Field label={label}>
          <Select
            aria-label={label}
            disabled={disabled}
            options={[...field.options]}
            value={String(value ?? "")}
            onValueChange={change}
          />
        </Field>
      );
    case "number":
      return (
        <NumberField
          label={label}
          disabled={disabled}
          value={Number(value ?? field.minimum ?? 0)}
          min={field.minimum ?? Number.MIN_SAFE_INTEGER}
          max={field.maximum ?? Number.MAX_SAFE_INTEGER}
          step={field.integer ? 1 : "any"}
          unit=""
          change={change}
        />
      );
    case "text":
      return (
        <Field label={label}>
          <Input
            aria-label={label}
            aria-invalid={invalid !== null}
            disabled={disabled}
            value={invalid ?? String(value ?? "")}
            maxLength={field.maxLength ?? 2000}
            onKeyDown={(event) => {
              if (event.key === "Escape") setInvalid(null);
            }}
            onChange={(event) => {
              const next = event.currentTarget.value;
              try {
                validateCommunitySetting(field, next);
              } catch {
                setInvalid(next);
                return;
              }
              setInvalid(null);
              change(next);
            }}
          />
          {invalid !== null && (
            <Text role="alert" tone="danger" size="small">
              Enter at least {Math.max(1, field.minLength ?? 0)} characters or
              press Escape to revert.
            </Text>
          )}
        </Field>
      );
  }
}
export function PluginProperties({
  manifest,
  componentId,
  disabled,
  apply,
}: {
  manifest: PluginManifest;
  componentId: string;
  disabled: boolean;
  apply: (manifest: PluginManifest) => void;
}) {
  const component = manifest.components.find((item) => item.id === componentId);
  return component?.properties?.map((field) => (
    <PropertyInput
      field={field}
      key={field.key}
      value={component.values?.[field.key] ?? field.default}
      disabled={disabled}
      change={(value) =>
        apply({
          ...manifest,
          components: manifest.components.map((item) =>
            item === component
              ? { ...item, values: { ...item.values, [field.key]: value } }
              : item,
          ),
        })
      }
    />
  ));
}
