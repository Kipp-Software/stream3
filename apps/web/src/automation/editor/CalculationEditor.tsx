import {
  calculateAutomationValue,
  type AutomationCalculation,
} from "@stream3/contracts";
import { Field } from "../../ui/Field";
import { NumberField } from "../../ui/NumberField";
import { Select } from "../../ui/Select";
import { Text } from "../../ui/Text";
import { CheckboxField } from "../../ui/Checkbox";
import { TemplateInput } from "./TemplateInput";
import { automationForm } from "../form.styles";

const units = ["seconds", "minutes", "hours", "days"] as const;
function Choice<T extends string>({
  label,
  value,
  values,
  change,
}: {
  label: string;
  value: T;
  values: readonly T[];
  change: (value: T) => void;
}) {
  return (
    <Field layout="row" xstyle={automationForm.field} label={label}>
      <Select
        aria-label={label}
        value={value}
        options={values.map((value) => ({ value, label: value }))}
        onValueChange={(value) => {
          const match = values.find((item) => item === value);
          if (match !== undefined) change(match);
        }}
      />
    </Field>
  );
}
function Properties({
  operation,
  change,
}: {
  operation: AutomationCalculation;
  change: (operation: AutomationCalculation) => void;
}) {
  switch (operation.type) {
    case "json-parse":
      return (
        <TemplateInput
          label="JSON"
          multiline
          value={operation.value}
          onChange={(value) => change({ ...operation, value })}
        />
      );
    case "json-stringify":
      return (
        <TemplateInput
          label="Value to serialize"
          value={operation.value}
          onChange={(value) => change({ ...operation, value })}
        />
      );
    case "split":
    case "join":
      return (
        <>
          <TemplateInput
            label={operation.type === "split" ? "Text" : "List"}
            value={operation.value}
            onChange={(value) => change({ ...operation, value })}
          />
          <TemplateInput
            label="Separator"
            value={operation.separator}
            onChange={(separator) => change({ ...operation, separator })}
          />
        </>
      );
    case "replace":
      return (
        <>
          <TemplateInput
            label="Text"
            value={operation.value}
            onChange={(value) => change({ ...operation, value })}
          />
          <TemplateInput
            label="Find text"
            value={operation.search}
            onChange={(search) => change({ ...operation, search })}
          />
          <TemplateInput
            label="Replace with"
            value={operation.replacement}
            onChange={(replacement) => change({ ...operation, replacement })}
          />
          <CheckboxField
            label="Replace all matches"
            checked={operation.all}
            onCheckedChange={(all) => change({ ...operation, all })}
          />
        </>
      );
    case "item":
      return (
        <>
          <TemplateInput
            label="List or object"
            value={operation.value}
            onChange={(value) => change({ ...operation, value })}
          />
          <TemplateInput
            label="Index or key"
            value={operation.key}
            onChange={(key) => change({ ...operation, key })}
          />
        </>
      );

    case "arithmetic":
      return (
        <>
          <Choice
            label="Arithmetic operation"
            value={operation.operator}
            values={[
              "add",
              "subtract",
              "multiply",
              "divide",
              "modulo",
              "power",
            ]}
            change={(operator) => change({ ...operation, operator })}
          />
          <TemplateInput
            label="Left operand"
            value={operation.left}
            onChange={(left) => change({ ...operation, left })}
          />
          <TemplateInput
            label="Right operand"
            value={operation.right}
            onChange={(right) => change({ ...operation, right })}
          />
        </>
      );
    case "text":
      return (
        <>
          <Choice
            label="Text operation"
            value={operation.operator}
            values={["uppercase", "lowercase", "trim", "length"]}
            change={(operator) => change({ ...operation, operator })}
          />
          <TemplateInput
            label="Text"
            value={operation.value}
            onChange={(value) => change({ ...operation, value })}
          />
        </>
      );
    case "format-number":
      return (
        <>
          <TemplateInput
            label="Number"
            value={operation.value}
            onChange={(value) => change({ ...operation, value })}
          />
          <NumberField
            label="Decimal places"
            unit=""
            value={operation.digits}
            min={0}
            max={12}
            step={1}
            change={(digits) => change({ ...operation, digits })}
          />
        </>
      );
    case "random":
      return (
        <>
          <TemplateInput
            label="Minimum"
            value={operation.minimum}
            onChange={(minimum) => change({ ...operation, minimum })}
          />
          <TemplateInput
            label="Maximum"
            value={operation.maximum}
            onChange={(maximum) => change({ ...operation, maximum })}
          />
          <CheckboxField
            label="Whole numbers"
            checked={operation.integer}
            onCheckedChange={(integer) => change({ ...operation, integer })}
          />
        </>
      );
    case "date-now":
      return (
        <Choice
          label="Date format"
          value={operation.format}
          values={["timestamp", "iso"]}
          change={(format) => change({ ...operation, format })}
        />
      );
    case "date-format":
      return (
        <>
          <TemplateInput
            label="Date"
            value={operation.value}
            onChange={(value) => change({ ...operation, value })}
          />
          <Choice
            label="Date format"
            value={operation.format}
            values={["iso", "date", "time", "timestamp"]}
            change={(format) => change({ ...operation, format })}
          />
        </>
      );
    case "date-add":
      return (
        <>
          <TemplateInput
            label="Date"
            value={operation.value}
            onChange={(value) => change({ ...operation, value })}
          />
          <TemplateInput
            label="Amount"
            value={operation.amount}
            onChange={(amount) => change({ ...operation, amount })}
          />
          <Choice
            label="Time unit"
            value={operation.unit}
            values={units}
            change={(unit) => change({ ...operation, unit })}
          />
        </>
      );
    case "date-difference":
      return (
        <>
          <TemplateInput
            label="First date"
            value={operation.left}
            onChange={(left) => change({ ...operation, left })}
          />
          <TemplateInput
            label="Subtract date"
            value={operation.right}
            onChange={(right) => change({ ...operation, right })}
          />
          <Choice
            label="Time unit"
            value={operation.unit}
            values={units}
            change={(unit) => change({ ...operation, unit })}
          />
        </>
      );
  }
}
export function CalculationEditor({
  operation,
  change,
}: {
  operation: AutomationCalculation;
  change: (operation: AutomationCalculation) => void;
}) {
  const runtime =
    operation.type === "date-now" ||
    operation.type === "random" ||
    Object.values(operation).some(
      (value) => typeof value === "string" && value.includes("{{"),
    );
  const preview = runtime
    ? null
    : calculateAutomationValue(operation, (value) => value);
  return (
    <>
      <Properties operation={operation} change={change} />

      {preview ? (
        <Text
          size="small"
          tone={preview.type === "error" ? "warning" : "muted"}
        >
          {preview.type === "error"
            ? preview.message
            : `Result: ${JSON.stringify(preview.value)}`}
        </Text>
      ) : null}
    </>
  );
}
