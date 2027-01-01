import * as stylex from "@stylexjs/stylex";
import { Plus, X } from "lucide-react";
import {
  automationValueLimits,
  type AutomationValue,
} from "@stream3/contracts";
import { Select } from "../../ui/Select";
import { Input } from "../../ui/Field";
import { CheckboxField } from "../../ui/Checkbox";
import { Button, IconButton } from "../../ui/Button";
import { TemplateInput } from "./TemplateInput";
import { space, colors } from "../../ui/tokens.stylex";
const kinds = {
  string: { label: "Text", create: () => "" },
  number: { label: "Number", create: () => 0 },
  boolean: { label: "Boolean", create: () => false },
  null: { label: "Empty", create: () => null },
  list: { label: "List", create: () => [] },
  object: { label: "Object", create: () => ({}) },
} satisfies Record<string, { label: string; create: () => AutomationValue }>;
/** Edit structured arguments directly; every field change remains a recoverable typed draft. */
export function RuntimeValueEditor({
  value,
  change,
  depth = 0,
  objectOnly = false,
}: {
  value: AutomationValue;
  change: (value: AutomationValue) => void;
  depth?: number;
  objectOnly?: boolean;
}) {
  const kind =
    value === null ? "null" : Array.isArray(value) ? "list" : typeof value;
  return (
    <div {...stylex.props(styles.stack)}>
      {!objectOnly && (
        <Select
          aria-label="Value type"
          value={kind}
          options={Object.entries(kinds)
            .filter(
              ([key]) =>
                key === kind ||
                depth < automationValueLimits.depth ||
                (key !== "list" && key !== "object"),
            )
            .map(([value, item]) => ({ value, label: item.label }))}
          onValueChange={(type) => {
            const found = Object.entries(kinds).find(([key]) => key === type);
            if (found) change(found[1].create());
          }}
        />
      )}
      {typeof value === "string" && (
        <TemplateInput label="Value" value={value} onChange={change} />
      )}
      {typeof value === "number" && (
        <Input
          aria-label="Value"
          type="number"
          value={String(value)}
          onChange={(event) => {
            const number = Number(event.target.value);
            if (Number.isFinite(number)) change(number);
          }}
        />
      )}
      {typeof value === "boolean" && (
        <CheckboxField label="True" checked={value} onCheckedChange={change} />
      )}
      {Array.isArray(value) && (
        <>
          {value.map((item, index) => (
            <div key={index} {...stylex.props(styles.entry)}>
              <span {...stylex.props(styles.index)}>{index}</span>
              <RuntimeValueEditor
                value={item}
                depth={depth + 1}
                change={(item) =>
                  change(value.map((old, at) => (at === index ? item : old)))
                }
              />
              <IconButton
                variant="quiet"
                label={`Remove item ${index + 1}`}
                onClick={() => change(value.filter((_, at) => at !== index))}
              >
                <X size={12} />
              </IconButton>
            </div>
          ))}
          <Button
            size="small"
            variant="quiet"
            disabled={
              depth >= automationValueLimits.depth ||
              value.length >= automationValueLimits.items
            }
            onClick={() => change([...value, ""])}
          >
            <Plus size={12} />
            Add item
          </Button>
        </>
      )}
      {value !== null && typeof value === "object" && !Array.isArray(value) && (
        <>
          {Object.entries(value).map(([key, item], index) => (
            <div key={index} {...stylex.props(styles.object)}>
              <div {...stylex.props(styles.row)}>
                <Input
                  aria-label={`Object key ${index + 1}`}
                  maxLength={100}
                  value={key}
                  onChange={(event) => {
                    const next = event.target.value;
                    if (next !== key && Object.hasOwn(value, next)) return;
                    change(
                      Object.fromEntries(
                        Object.entries(value).map(([name, item]) => [
                          name === key ? next : name,
                          item,
                        ]),
                      ),
                    );
                  }}
                />
                <IconButton
                  variant="quiet"
                  label={`Remove field ${key}`}
                  onClick={() =>
                    change(
                      Object.fromEntries(
                        Object.entries(value).filter(([name]) => name !== key),
                      ),
                    )
                  }
                >
                  <X size={12} />
                </IconButton>
              </div>
              <RuntimeValueEditor
                value={item}
                depth={depth + 1}
                change={(item) => change({ ...value, [key]: item })}
              />
            </div>
          ))}
          <Button
            size="small"
            variant="quiet"
            disabled={
              depth >= automationValueLimits.depth ||
              Object.keys(value).length >= automationValueLimits.keys
            }
            onClick={() => {
              let index = 1;
              while (Object.hasOwn(value, `field${index}`)) index++;
              change({ ...value, [`field${index}`]: "" });
            }}
          >
            <Plus size={12} />
            Add field
          </Button>
        </>
      )}
    </div>
  );
}
const styles = stylex.create({
  stack: {
    display: "flex",
    flexDirection: "column",
    gap: space.xs,
    minWidth: 0,
  },
  entry: {
    display: "grid",
    gridTemplateColumns: "20px minmax(0,1fr) 28px",
    gap: space.xs,
    alignItems: "start",
  },
  index: { display: "flex", alignItems: "center", minHeight: 28 },
  object: {
    borderInlineStartWidth: 1,
    borderInlineStartStyle: "solid",
    borderInlineStartColor: colors["--line"],
    paddingInlineStart: space.sm,
    display: "flex",
    flexDirection: "column",
    gap: space.xs,
  },
  row: { display: "flex", alignItems: "center", gap: space.xs, minWidth: 0 },
});
