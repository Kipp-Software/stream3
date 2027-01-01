import {
  obsScreenshotDirectoryFamily,
  type AutomationObsScreenshot,
} from "@stream3/contracts";
import { TemplateInput } from "../editor/TemplateInput";
import { Field, Input } from "../../ui/Field";
import { NumberField } from "../../ui/NumberField";
import { Select } from "../../ui/Select";

export function ObsScreenshotEditor({
  operation,
  external,
  onChange,
}: {
  external: boolean;
  operation: AutomationObsScreenshot;
  onChange: (operation: AutomationObsScreenshot) => void;
}) {
  return (
    <>
      <Field
        label="Screenshot directory"
        description={
          external
            ? "Use an existing directory on the OBS Studio computer."
            : undefined
        }
        validationMode="onChange"
        validate={(value) => {
          try {
            obsScreenshotDirectoryFamily(String(value));
            return null;
          } catch {
            return "Use a literal absolute directory on the target computer. Templates are only allowed in the filename.";
          }
        }}
      >
        <Input
          aria-label="Screenshot directory"
          value={operation.directory}
          maxLength={2000}
          spellCheck={false}
          onChange={(event) =>
            onChange({ ...operation, directory: event.target.value })
          }
        />
      </Field>
      <Field label="Filename">
        <TemplateInput
          label="Screenshot filename"
          value={operation.filename}
          maxLength={2000}
          onChange={(filename) => onChange({ ...operation, filename })}
        />
      </Field>
      <Field label="Image format">
        <Input
          aria-label="Screenshot format"
          value={operation.format}
          maxLength={32}
          spellCheck={false}
          onChange={(event) =>
            onChange({ ...operation, format: event.target.value.toLowerCase() })
          }
        />
      </Field>
      <Field label="Image size">
        <Select
          aria-label="Screenshot size"
          value={operation.size ?? "exact"}
          options={[
            { value: "original", label: "Original resolution" },
            { value: "fit-width", label: "Fit width / keep aspect ratio" },
            { value: "fit-height", label: "Fit height / keep aspect ratio" },
            { value: "exact", label: "Exact width and height" },
          ]}
          onValueChange={(size) =>
            onChange({
              ...operation,
              size: size as AutomationObsScreenshot["size"],
            })
          }
        />
      </Field>
      {operation.size !== "original" && operation.size !== "fit-height" && (
        <NumberField
          label="Width"
          unit="px"
          value={operation.width}
          min={8}
          max={4096}
          step={1}
          change={(width) => onChange({ ...operation, width })}
        />
      )}
      {operation.size !== "original" && operation.size !== "fit-width" && (
        <NumberField
          label="Height"
          unit="px"
          value={operation.height}
          min={8}
          max={4096}
          step={1}
          change={(height) => onChange({ ...operation, height })}
        />
      )}
      <NumberField
        label="Encoder quality"
        unit=""
        value={operation.quality}
        min={-1}
        max={100}
        step={1}
        change={(quality) => onChange({ ...operation, quality })}
      />
    </>
  );
}
