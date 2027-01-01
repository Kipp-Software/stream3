import {
  isMacScreenCapture,
  type ObsSourceConfiguration,
  type ObsInputSettings,
} from "@stream3/contracts";
import { NumberField } from "../ui/NumberField";
import { Button } from "../ui/Button";
import type { ComponentProps } from "react";
import { Field, Input, PasswordInput, Textarea } from "../ui/Field";
import { Select } from "../ui/Select";
import { CheckboxField } from "../ui/Checkbox";
import { ColorField } from "../ui/ColorField";
import { pendingObsControl } from "./obs-settings";

export function ObsSourceFields({
  configuration,
  settings,
  update,
  onPress,
  buttonsDisabled = false,
  location,
}: {
  configuration: Pick<ObsSourceConfiguration, "fields" | "settings"> & {
    inputKind?: string;
  };
  settings: ObsInputSettings;
  update: (key: string, value: string | number | boolean) => void;
  buttonsDisabled?: boolean;
  onPress?: (key: string) => void;
  location?: {
    editing: (active: boolean) => void;
    invalidKey?: string;
    browse?: (key: string) => void;
    busy: boolean;
  };
}) {
  const screenCapture = isMacScreenCapture(configuration.inputKind ?? "");
  const pending = pendingObsControl(configuration.fields, settings);
  return (
    <>
      {configuration.fields.map((field) => {
        if (pending && pending !== field) return null;
        const locked = !!field.refreshOnChange && buttonsDisabled && !pending;
        const value = settings[field.key] ?? configuration.settings[field.key];
        switch (field.type) {
          case "button":
            return (
              <Field
                key={field.key}
                label="Capture target"
                description={field.description}
              >
                <Button
                  type="button"
                  disabled={buttonsDisabled}
                  aria-description={field.description}
                  onClick={() => onPress?.(field.key)}
                >
                  {field.label}
                </Button>
              </Field>
            );

          case "boolean":
            return (
              <CheckboxField
                key={field.key}
                label={field.label}
                disabled={locked}
                checked={value === true}
                onCheckedChange={(checked) => update(field.key, checked)}
              />
            );
          case "list": {
            const selected = field.options.findIndex(
              (option) => !option.disabled && option.value === value,
            );
            const available = field.options.some((option) => !option.disabled);
            const display = screenCapture && field.key === "display_uuid";
            const hint = !available
              ? display
                ? "No displays available. Review Screen Recording in Capture & devices, then refresh choices."
                : "No choices available. Check the device or open the app, then refresh choices."
              : display && selected < 0
                ? "Select a display to start the preview."
                : undefined;
            return (
              <Field
                key={field.key}
                label={field.label}
                description={field.description || hint}
              >
                <Select
                  disabled={!available || locked}
                  filterLabel={
                    field.options.length > 8
                      ? `Filter ${field.label.toLowerCase()}`
                      : undefined
                  }
                  value={selected < 0 ? "" : String(selected)}
                  options={[
                    {
                      value: "",
                      label: `Choose ${field.label.toLowerCase()}…`,
                      disabled: true,
                    },
                    ...field.options.map((option, index) => ({
                      value: String(index),
                      label: option.label || "None",
                      disabled: option.disabled,
                    })),
                  ]}
                  onValueChange={(index) => {
                    const option = field.options[Number(index)];
                    if (index && option && !option.disabled)
                      update(field.key, option.value);
                  }}
                />
              </Field>
            );
          }
          case "color": {
            const packed = typeof value === "number" ? value : 0xffffffff;
            const hex = `#${[packed & 255, (packed >>> 8) & 255, (packed >>> 16) & 255, packed >>> 24].map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
            return (
              <ColorField
                key={field.key}
                label={field.label}
                value={hex}
                change={(hex) => {
                  if (hex === "transparent") {
                    update(field.key, 0);
                    return;
                  }
                  const rgb = Number.parseInt(hex.slice(1, 7), 16);
                  const alpha =
                    hex.length === 9 ? Number.parseInt(hex.slice(7), 16) : 255;
                  update(
                    field.key,
                    ((alpha << 24) |
                      ((rgb & 255) << 16) |
                      (rgb & 0xff00) |
                      (rgb >>> 16)) >>>
                      0,
                  );
                }}
              />
            );
          }
          case "number":
            return (
              <NumberField
                key={field.key}
                label={field.label}
                unit=""
                min={field.min ?? 1}
                max={field.max ?? 8192}
                step={field.step ?? 1}
                value={typeof value === "number" ? value : 0}
                change={(next) => update(field.key, next)}
              />
            );
          case "file":
          case "url": {
            const widget = field.type === "url";
            const input: ComponentProps<typeof Input> = {
              value: typeof value === "string" ? value : "",
              maxLength: 4096,
              spellCheck: false,
              onChange: (event) => {
                location?.editing(true);
                update(field.key, event.target.value);
              },
              onBlur: () => location?.editing(false),
              onKeyDown: (event) => {
                if (event.key !== "Enter" || event.nativeEvent.isComposing)
                  return;
                event.preventDefault();
                event.currentTarget.blur();
              },
            };
            return (
              <Field
                key={field.key}
                label={field.label}
                description={
                  field.description ??
                  (widget
                    ? "Only load trusted widgets. Keep this link private."
                    : undefined)
                }
                error={
                  location?.invalidKey !== field.key
                    ? undefined
                    : widget
                      ? "Enter an HTTP or HTTPS widget link without credentials, or clear the field. Use Built-in scene output for stream3 overlays."
                      : "Enter the full path on the computer running stream3 or clear the field."
                }
              >
                {widget ? (
                  <PasswordInput
                    {...input}
                    secretLabel="widget URL"
                    inputMode="url"
                    placeholder="https://…"
                    autoComplete="new-password"
                  />
                ) : (
                  <Input {...input} />
                )}
                {!widget && location?.browse && (
                  <Button
                    type="button"
                    size="small"
                    disabled={location.busy}
                    onClick={() => location.browse?.(field.key)}
                  >
                    Choose file…
                  </Button>
                )}
              </Field>
            );
          }
          case "text": {
            const Control =
              field.key === "text" &&
              configuration.inputKind?.startsWith("text_")
                ? Textarea
                : Input;
            return (
              <Field
                key={field.key}
                label={field.label}
                description={field.description}
              >
                <Control
                  value={typeof value === "string" ? value : ""}
                  maxLength={4096}
                  onChange={(event) => update(field.key, event.target.value)}
                />
              </Field>
            );
          }
        }
      })}
    </>
  );
}
