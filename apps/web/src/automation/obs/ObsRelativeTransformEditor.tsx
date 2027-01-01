import type { AutomationObsOperation } from "@stream3/contracts";
import { Field } from "../../ui/Field";
import { NumberField } from "../../ui/NumberField";
import { Select } from "../../ui/Select";

type Operation = Extract<AutomationObsOperation, { type: "flip" | "rotate" }>;
export function ObsRelativeTransformEditor({
  operation,
  onChange,
}: {
  operation: Operation;
  onChange: (operation: Operation) => void;
}) {
  return (
    <>
      {operation.type === "flip" ? (
        <Field label="Flip direction">
          <Select
            aria-label="Flip direction"
            value={operation.axis}
            options={[
              { value: "horizontal", label: "Horizontal" },
              { value: "vertical", label: "Vertical" },
              { value: "both", label: "Both" },
            ]}
            onValueChange={(axis) =>
              onChange({ ...operation, axis: axis as typeof operation.axis })
            }
          />
        </Field>
      ) : (
        <>
          <Field label="Rotation mode">
            <Select
              aria-label="Rotation mode"
              value={operation.mode}
              options={[
                { value: "absolute", label: "Absolute" },
                { value: "relative", label: "Add to current" },
              ]}
              onValueChange={(mode) =>
                onChange({ ...operation, mode: mode as typeof operation.mode })
              }
            />
          </Field>
          <NumberField
            label="Degrees"
            unit="°"
            min={-360}
            max={360}
            step="any"
            value={operation.degrees}
            change={(degrees) => onChange({ ...operation, degrees })}
          />
        </>
      )}
    </>
  );
}
