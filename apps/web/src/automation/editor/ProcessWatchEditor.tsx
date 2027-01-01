import type { CoreProcessWatch } from "@stream3/contracts";
import { Field } from "../../ui/Field";
import { NumberField } from "../../ui/NumberField";
import { CheckboxField } from "../../ui/Checkbox";
import { TemplateInput } from "./TemplateInput";
import { automationForm } from "../form.styles";
export function ProcessWatchEditor({
  configuration,
  change,
}: {
  configuration: CoreProcessWatch;
  change: (configuration: CoreProcessWatch) => void;
}) {
  return (
    <>
      <Field layout="row" xstyle={automationForm.field} label="Watcher ID">
        <TemplateInput
          label="Watcher ID"
          value={configuration.id}
          onChange={(id) => change({ ...configuration, id })}
        />
      </Field>
      <Field layout="row" xstyle={automationForm.field} label="Process name">
        <TemplateInput
          label="Process name"
          value={configuration.name}
          onChange={(name) => change({ ...configuration, name })}
        />
      </Field>
      <CheckboxField
        label="Enabled"
        checked={configuration.enabled}
        onCheckedChange={(enabled) => change({ ...configuration, enabled })}
      />
      <CheckboxField
        label="Include running processes"
        checked={configuration.includeRunning ?? false}
        onCheckedChange={(includeRunning) =>
          change({ ...configuration, includeRunning })
        }
      />
      <NumberField
        label="Poll interval"
        unit="s"
        min={1}
        max={3600}
        step={1}
        value={configuration.intervalSeconds}
        change={(intervalSeconds) =>
          change({ ...configuration, intervalSeconds })
        }
      />
    </>
  );
}
