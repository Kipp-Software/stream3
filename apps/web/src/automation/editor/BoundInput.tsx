import type { StepBinding } from "@stream3/contracts";
import { Field, Input } from "../../ui/Field";
import { automationForm } from "../form.styles";

export function boundInput(
  bindings: readonly StepBinding[] | undefined,
  key: string,
  label: string,
) {
  const binding = bindings?.find((item) => item.field === key);
  return binding ? (
    <Field layout="row" xstyle={automationForm.field} label={label} key={key}>
      <Input
        readOnly
        value={binding.from}
        title={binding.from}
        aria-label={label + " from earlier result"}
      />
    </Field>
  ) : null;
}
