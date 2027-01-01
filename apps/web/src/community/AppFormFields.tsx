import type { ReactNode } from "react";
import {
  communityFieldVisible,
  validateCommunitySetting,
  type CommunitySetting,
  type CommunitySettingValues,
} from "@stream3/contracts";
import * as stylex from "@stylexjs/stylex";
import { Input, Textarea } from "../ui/Field";
import { Slider } from "../ui/Slider";
import { Checkbox } from "../ui/Checkbox";
import { Select } from "../ui/Select";
import { integrationStyles as layout } from "../ui/integration.styles";
import { space, type } from "../ui/tokens.stylex";

export function communitySettingError(
  field: CommunitySetting,
  values: CommunitySettingValues,
): string | undefined {
  if (field.type === "secret" || !communityFieldVisible(field, values)) return;
  const value = values[field.key];
  try {
    if (value === undefined)
      return field.required || (field.type === "repeat" && field.minRows)
        ? field.label + " is required."
        : undefined;
    validateCommunitySetting(field, value);
  } catch (cause) {
    if (field.type === "number") {
      const bounds =
        field.minimum !== undefined && field.maximum !== undefined
          ? ` between ${field.minimum} and ${field.maximum}`
          : field.minimum !== undefined
            ? ` of at least ${field.minimum}`
            : field.maximum !== undefined
              ? ` no greater than ${field.maximum}`
              : "";
      return `Enter ${field.integer ? "a whole number" : "a number"}${bounds}.`;
    }
    return cause instanceof Error ? cause.message : `Check ${field.label}.`;
  }
}

export function AppFieldGroups<T extends { group?: string }>({
  fields,
  grid,
  children,
}: {
  fields: readonly T[];
  grid?: boolean;
  children: (field: T) => ReactNode;
}) {
  const groups = new Map<string, T[]>();
  for (const field of fields) {
    const group = field.group ?? "";
    const list = groups.get(group) ?? [];
    list.push(field);
    groups.set(group, list);
  }
  const content = (items: T[]) =>
    grid ? (
      <div key="" {...stylex.props(styles.grid)}>
        {items.map(children)}
      </div>
    ) : (
      items.map(children)
    );
  return Array.from(groups, ([name, items]) =>
    name ? (
      <section key={name} aria-label={name} {...stylex.props(layout.section)}>
        <h4 {...stylex.props(layout.sectionTitle, styles.group)}>{name}</h4>
        {content(items)}
      </section>
    ) : (
      content(items)
    ),
  );
}
const styles = stylex.create({
  grid: {
    display: "grid",
    minWidth: 0,
    gap: space.lg,
    gridTemplateColumns: "repeat(6, minmax(0,1fr))",
  },
  group: { fontSize: type.body, overflowWrap: "anywhere" },
  range: {
    display: "grid",
    gridTemplateColumns: "minmax(0,1fr) minmax(60px,34%)",
    alignItems: "center",
    gap: space.md,
    minWidth: 0,
  },
});

type ScalarField = Extract<
  CommunitySetting,
  { type: "text" | "boolean" | "number" | "choice" }
>;
export function ScalarInput({
  field,
  disabled,
  value,
  onChange,
}: {
  field: ScalarField;
  disabled: boolean;
  value: string | boolean | number | undefined;
  onChange: (value: string | number | boolean | null) => void;
}) {
  const props = { "aria-label": field.label, disabled };
  if (field.type === "boolean")
    return field.required && field.default === undefined ? (
      <Select
        {...props}
        value={String(value ?? "")}
        options={[
          { value: "", label: "Choose…" },
          { value: "true", label: "Yes" },
          { value: "false", label: "No" },
        ]}
        onValueChange={(next) => onChange(next === "" ? null : next === "true")}
      />
    ) : (
      <Checkbox
        {...props}
        checked={value === true}
        onCheckedChange={onChange}
      />
    );
  if (field.type === "choice")
    return (
      <Select
        {...props}
        value={String(value ?? "")}
        options={[{ value: "", label: "Choose…" }, ...field.options]}
        onValueChange={(next) => onChange(next || null)}
      />
    );
  if (field.type === "text" && field.editor === "multiline")
    return (
      <Textarea
        {...props}
        rows={4}
        value={String(value ?? "")}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  const input = (
    <Input
      {...props}
      type={field.type === "number" ? "number" : (field.editor ?? "text")}
      step={field.type === "number" && !field.integer ? "any" : undefined}
      value={String(value ?? "")}
      onChange={(event) => {
        const text = event.target.value;
        onChange(
          field.type === "text"
            ? text
            : text === ""
              ? field.required
                ? ""
                : null
              : Number(text),
        );
      }}
    />
  );
  if (field.type !== "number" || field.editor !== "slider") return input;
  return (
    <div {...stylex.props(styles.range)}>
      <Slider
        aria-label={field.label + " slider"}
        disabled={disabled}
        min={field.minimum}
        max={field.maximum}
        step={field.integer ? 1 : (field.maximum! - field.minimum!) / 100}
        value={typeof value === "number" ? value : field.default!}
        onValueChange={(next) => onChange(Number(next.toPrecision(12)))}
      />
      {input}
    </div>
  );
}
