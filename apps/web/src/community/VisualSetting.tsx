import { useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import {
  communityRows,
  communityMinimumRows,
  communitySettingDefaults,
  type CommunitySetting,
  type CommunityRow,
  type PluginAsset,
} from "@stream3/contracts";
import { Field, Input } from "../ui/Field";
import { Select } from "../ui/Select";
import { Button } from "../ui/Button";
import { ActionGroup } from "../ui/ActionGroup";
import { Text } from "../ui/Text";
import { integrationStyles as layout } from "../ui/integration.styles";
import { ScalarInput } from "./AppFormFields";

type Visual = Extract<CommunitySetting, { type: "asset" | "repeat" | "color" }>;
type Change = (value: string | number | boolean | null) => void;

export function VisualSetting({
  field,
  value,
  assets,
  origin,
  disabled,
  change,
}: {
  field: Visual;
  value: unknown;
  assets: readonly PluginAsset[];
  origin: string;
  disabled: boolean;
  change: Change;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [cleared, setCleared] = useState<string>();
  if (field.type === "color") {
    const current = typeof value === "string" ? value : "";
    return (
      <ActionGroup>
        <Input
          type="color"
          aria-label={field.label + " picker"}
          disabled={disabled}
          value={
            /^#[0-9a-f]{6}/i.test(current) ? current.slice(0, 7) : "#ffffff"
          }
          xstyle={styles.swatch}
          onChange={(event) =>
            change(
              event.currentTarget.value +
                (current.length === 9 ? current.slice(7) : ""),
            )
          }
        />
        <Input
          aria-label={field.label + " value"}
          disabled={disabled}
          maxLength={11}
          placeholder="#ffffff"
          value={current}
          onChange={(event) => change(event.currentTarget.value || null)}
        />
      </ActionGroup>
    );
  }
  if (field.type === "asset") {
    const selected = assets.find((asset) => asset.path === value);
    return (
      <ActionGroup>
        <Select
          aria-label={field.label}
          disabled={disabled}
          value={typeof value === "string" ? value : ""}
          filterLabel={field.aliases.length > 8 ? "Filter assets" : undefined}
          onValueChange={(v) => change(v || null)}
          options={[
            { value: "", label: "Choose…" },
            ...field.aliases.map((alias) => ({ value: alias, label: alias })),
          ]}
        />
        {selected?.mime.startsWith("image/") && (
          <img
            alt={selected.path}
            src={origin + "/plugin-assets/" + selected.hash}
            {...stylex.props(styles.image)}
          />
        )}
        {selected && !selected.mime.startsWith("image/") && (
          <Text size="small">{selected.mime}</Text>
        )}
      </ActionGroup>
    );
  }
  // Keep oversized draft rows editable. The configuration boundary validates
  // the complete encoded group before it can be saved or previewed.
  const rows: CommunityRow[] =
    typeof value === "string"
      ? JSON.parse(value)
      : communityRows(field, undefined);
  const min = communityMinimumRows(field);
  const publish = (list: CommunityRow[]) => change(JSON.stringify(list));
  function focus(index: number) {
    requestAnimationFrame(() => {
      const next =
        container.current?.querySelectorAll<HTMLElement>("[data-row]");
      const target = next?.[index] ?? container.current;
      (
        target?.querySelector<HTMLElement>(
          "input:not(:disabled),[role=combobox]:not(:disabled)",
        ) ?? target?.querySelector<HTMLElement>("button:not(:disabled)")
      )?.focus();
    });
  }
  return (
    <div
      ref={container}
      onBlur={() => setCleared(undefined)}
      {...stylex.props(layout.section)}
    >
      {rows.map((row, i) => (
        <div key={i} data-row="" {...stylex.props(layout.section)}>
          <div {...stylex.props(layout.row)}>
            <Text size="small">
              {field.label} · {i + 1}
            </Text>
            <Button
              size="small"
              disabled={disabled || rows.length <= min}
              aria-label={"Remove " + field.label + " " + (i + 1)}
              onClick={() => {
                publish(rows.filter((_, index) => index !== i));
                focus(Math.max(0, Math.min(i, rows.length - 2)));
              }}
            >
              Remove
            </Button>
          </div>
          {field.fields.map((part) => {
            const id = i + ":" + part.key;
            const current =
              row[part.key] ?? (cleared === id ? undefined : part.default);
            const update: Change = (next) => {
              const item = { ...row };
              if (next === null) {
                delete item[part.key];
                // Leave room to type a replacement before restoring the
                // default on blur. Keep the saved row sparse.
                if (part.type === "color" || part.type === "number")
                  setCleared(id);
              } else item[part.key] = next;
              publish(rows.map((entry, index) => (index === i ? item : entry)));
            };
            return (
              <Field
                key={part.key}
                label={part.label + (part.required ? " *" : "")}
                description={part.description}
              >
                {part.type === "color" || part.type === "asset" ? (
                  <VisualSetting
                    disabled={disabled}
                    field={part}
                    value={current}
                    assets={assets}
                    origin={origin}
                    change={update}
                  />
                ) : (
                  <ScalarInput
                    field={part}
                    value={current}
                    onChange={update}
                    disabled={disabled}
                  />
                )}
              </Field>
            );
          })}
        </div>
      ))}
      <ActionGroup>
        <Button
          size="small"
          disabled={disabled || rows.length >= field.maxRows}
          onClick={() => {
            publish([...rows, { ...communitySettingDefaults(field.fields) }]);
            focus(rows.length);
          }}
        >
          Add row
        </Button>
        <Text size="small" tone="muted">
          {rows.length} / {field.maxRows}
        </Text>
      </ActionGroup>
    </div>
  );
}
const styles = stylex.create({
  swatch: { width: 38, flexShrink: 0, paddingBlock: 2, paddingInline: 2 },
  image: { width: 42, height: 38, objectFit: "contain" },
});
