import { useRef } from "react";
import { Field } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { TemplateInput } from "../editor/TemplateInput";
import { automationForm } from "../form.styles";
export function GuestStarFlagField({
  label,
  value,
  change,
  enabledLabel = "Enabled",
  disabledLabel = "Disabled",
  unchangedLabel = "Unchanged",
}: {
  label: string;
  value?: boolean;
  change: (value: boolean | undefined) => void;
  enabledLabel?: string;
  disabledLabel?: string;
  unchangedLabel?: string;
}) {
  return (
    <Field label={label} layout="row" xstyle={automationForm.field}>
      <Select
        aria-label={label}
        value={value === undefined ? "unchanged" : String(value)}
        options={[
          { value: "unchanged", label: unchangedLabel },
          { value: "true", label: enabledLabel },
          { value: "false", label: disabledLabel },
        ]}
        onValueChange={(value) =>
          change(value === "unchanged" ? undefined : value === "true")
        }
      />
    </Field>
  );
}
export function GuestStarNumberField({
  label,
  value,
  change,
}: {
  label: string;
  value?: number | string;
  change: (value: number | string | undefined) => void;
}) {
  const previous = useRef<number | string>(value ?? "");
  return (
    <>
      <Field label={label} layout="row" xstyle={automationForm.field}>
        <Select
          aria-label={`${label} update`}
          value={value === undefined ? "unchanged" : "set"}
          options={[
            { value: "unchanged", label: "Unchanged" },
            { value: "set", label: "Set value" },
          ]}
          onValueChange={(mode) => {
            if (value !== undefined) previous.current = value;
            change(mode === "unchanged" ? undefined : previous.current);
          }}
        />
      </Field>
      {value !== undefined && (
        <Field label="Value" layout="row" xstyle={automationForm.field}>
          <TemplateInput
            label={`${label} value`}
            value={String(value)}
            maxLength={2000}
            onChange={change}
          />
        </Field>
      )}
    </>
  );
}
