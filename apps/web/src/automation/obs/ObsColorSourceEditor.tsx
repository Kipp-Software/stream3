import type { AutomationObsColor } from "@stream3/contracts";
import { Field, Input } from "../../ui/Field";
import { Select } from "../../ui/Select";

export function ObsColorSourceEditor({
  color,
  onChange,
}: {
  color: AutomationObsColor;
  onChange: (color: AutomationObsColor) => void;
}) {
  return (
    <>
      <Field label="Color mode">
        <Select
          aria-label="Color mode"
          value={color.mode}
          options={[
            { value: "fixed", label: "Fixed RGBA" },
            { value: "random", label: "Random opaque RGB" },
          ]}
          onValueChange={(mode) =>
            onChange(
              mode === "random"
                ? { mode }
                : { mode: "fixed", rgba: "#FFFFFFFF" },
            )
          }
        />
      </Field>
      {color.mode === "fixed" && (
        <>
          <Field
            label="RGBA"
            validationMode="onChange"
            validate={(value) =>
              typeof value === "string" &&
              (/^#[0-9a-fA-F]{8}$/.test(value) ||
                /^\{\{\s*[\w.]+\s*\}\}$/.test(value))
                ? null
                : "Use #RRGGBBAA or a whole reference. Unfinished text is kept in this draft."
            }
          >
            <Input
              aria-label="RGBA color"
              value={color.rgba}
              maxLength={2000}
              spellCheck={false}
              onChange={(event) =>
                onChange({ ...color, rgba: event.target.value })
              }
            />
          </Field>
          <Field label="RGB picker">
            <Input
              aria-label="RGB color picker"
              type="color"
              value={
                /^#[0-9a-fA-F]{8}$/.test(color.rgba)
                  ? color.rgba.slice(0, 7)
                  : "#ffffff"
              }
              onChange={(event) =>
                onChange({
                  ...color,
                  rgba:
                    event.target.value +
                    (/^#[0-9a-fA-F]{8}$/.test(color.rgba)
                      ? color.rgba.slice(7)
                      : "FF"),
                })
              }
            />
          </Field>
        </>
      )}
    </>
  );
}
