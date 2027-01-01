import {
  getSourceRangeDescriptor,
  type AutomationDefinition,
} from "@stream3/contracts";
import { Field } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { CheckboxField } from "../../ui/Checkbox";

type Trigger = Extract<
  AutomationDefinition["triggers"][number],
  { type: "event" }
>;
export function SourceRangeEditor({
  trigger,
  change,
}: {
  trigger: Trigger;
  change: (trigger: Trigger) => void;
}) {
  const descriptor = getSourceRangeDescriptor(trigger);
  if (!descriptor) return null;
  return (
    <>
      <Field label="Range matching">
        <Select
          value={trigger.sourceRange ? "source" : "native"}
          options={[
            { value: "native", label: "All matching (native)" },
            { value: "source", label: "Source priority" },
          ]}
          onValueChange={(value) =>
            change({
              ...trigger,
              sourceRange:
                value === "source" ? { alwaysRun: false } : undefined,
            })
          }
        />
      </Field>
      {trigger.sourceRange && (
        <>
          <CheckboxField
            label="Always run"
            checked={trigger.sourceRange.alwaysRun}
            onCheckedChange={(alwaysRun) =>
              change({ ...trigger, sourceRange: { alwaysRun } })
            }
          />
        </>
      )}
    </>
  );
}
