import type { Stream3Client } from "@stream3/client";
import type { KickRandomUsersOperation } from "@stream3/contracts";
import { Field } from "../../ui/Field";
import { CheckboxField } from "../../ui/Checkbox";
import { NumberField } from "../../ui/NumberField";
import { TemplateInput } from "../editor/TemplateInput";
import { RandomUserGroupsField } from "../resources/RandomUserGroupsField";
import { automationForm } from "../form.styles";
export function KickRandomUsersEditor({
  client,
  active,
  operation: op,
  change,
}: {
  client: Stream3Client;
  active: boolean;
  operation: KickRandomUsersOperation;
  change: (operation: KickRandomUsersOperation) => void;
}) {
  return (
    <>
      <Field label="Count" layout="row" xstyle={automationForm.field}>
        <TemplateInput
          label="User count"
          value={String(op.count)}
          onChange={(count) => change({ ...op, count })}
        />
      </Field>
      <CheckboxField
        label="Present only"
        checked={op.presentOnly}
        onCheckedChange={(presentOnly) => change({ ...op, presentOnly })}
      />
      {op.presentOnly && (
        <NumberField
          xstyle={automationForm.number}
          label="Active within"
          min={1}
          max={1440}
          step={1}
          unit="min"
          value={op.withinMinutes}
          change={(withinMinutes) => change({ ...op, withinMinutes })}
        />
      )}
      <RandomUserGroupsField
        client={client}
        active={active}
        value={op.groups}
        change={(groups) => change({ ...op, groups })}
      />
    </>
  );
}
