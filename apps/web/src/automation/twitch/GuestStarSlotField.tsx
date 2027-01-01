import { useRef } from "react";
import { Field } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { TemplateInput } from "../editor/TemplateInput";
import { automationForm } from "../form.styles";
const guestSlots = [1, 2, 3, 4, 5, 6] as const;
export function GuestStarSlotField({
  label,
  value,
  change,
  assignment = false,
}: {
  label: string;
  value: number | string;
  change: (value: number | string) => void;
  assignment?: boolean;
}) {
  const slots: readonly number[] = assignment ? guestSlots : [0, ...guestSlots];
  const literal = slots.some((slot) => String(slot) === String(value))
    ? String(value)
    : !assignment && value === "SCREENSHARE"
      ? "SCREENSHARE"
      : undefined;
  const custom = useRef(literal === undefined ? String(value) : "{{slot}}");
  return (
    <>
      <Field label={label} layout="row" xstyle={automationForm.field}>
        <Select
          aria-label={label}
          value={literal ?? "custom"}
          options={[
            ...slots.map((slot) => ({
              value: String(slot),
              label: slot === 0 ? "Host (0)" : `Slot ${slot}`,
            })),
            ...(!assignment
              ? [{ value: "SCREENSHARE", label: "Screen share" }]
              : []),
            { value: "custom", label: "Custom or variable" },
          ]}
          onValueChange={(next) => {
            if (literal === undefined) custom.current = String(value);
            change(
              next === "custom"
                ? custom.current
                : next === "SCREENSHARE"
                  ? next
                  : Number(next),
            );
          }}
        />
      </Field>
      {literal === undefined && (
        <Field label="Slot value" layout="row" xstyle={automationForm.field}>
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
