import type { ControlCenterOperation } from "@stream3/contracts";
import { Field, Input } from "../../ui/Field";
import { NumberField } from "../../ui/NumberField";
import { Select } from "../../ui/Select";
import { CheckboxField } from "../../ui/Checkbox";
import { automationForm } from "../form.styles";
export function ElgatoControlCenterEditor({
  operation,
  change,
}: {
  operation: ControlCenterOperation;
  change: (operation: ControlCenterOperation) => void;
}) {
  if (operation.type === "control-center-configure") {
    const device = operation.device;
    return (
      <>
        {(
          [
            ["id", "Device ID"],
            ["name", "Name"],
            ["host", "Host"],
          ] as const
        ).map(([key, label]) => (
          <Field
            key={key}
            label={label}
            layout="row"
            xstyle={automationForm.field}
          >
            <Input
              value={device[key]}
              onChange={(event) =>
                change({
                  ...operation,
                  device: { ...device, [key]: event.target.value },
                })
              }
            />
          </Field>
        ))}
        <NumberField
          label="Port"
          unit=""
          min={1}
          max={65535}
          step={1}
          value={device.port}
          change={(port) =>
            change({ ...operation, device: { ...device, port } })
          }
        />
        <NumberField
          label="Poll interval"
          unit="ms"
          min={1000}
          max={60000}
          step={1000}
          value={device.pollIntervalMs}
          change={(pollIntervalMs) =>
            change({ ...operation, device: { ...device, pollIntervalMs } })
          }
        />
        <NumberField
          label="Current revision"
          max={Number.MAX_SAFE_INTEGER}
          unit=""
          min={0}
          step={1}
          value={operation.expectedRevision}
          change={(expectedRevision) =>
            change({ ...operation, expectedRevision })
          }
        />
        <CheckboxField
          label="Enabled"
          checked={device.enabled}
          onCheckedChange={(enabled) =>
            change({ ...operation, device: { ...device, enabled } })
          }
        />
      </>
    );
  }
  return (
    <>
      <Field label="Device ID" layout="row" xstyle={automationForm.field}>
        <Input
          value={operation.deviceId}
          onChange={(event) =>
            change({ ...operation, deviceId: event.target.value })
          }
        />
      </Field>
      {operation.type === "control-center-remove" && (
        <NumberField
          label="Current revision"
          max={Number.MAX_SAFE_INTEGER}
          unit=""
          min={1}
          step={1}
          value={operation.expectedRevision}
          change={(expectedRevision) =>
            change({ ...operation, expectedRevision })
          }
        />
      )}
      {operation.type === "control-center-power" && (
        <Field label="Power" layout="row" xstyle={automationForm.field}>
          <Select
            value={operation.state}
            options={[
              { value: "on", label: "On" },
              { value: "off", label: "Off" },
              { value: "toggle", label: "Toggle" },
            ]}
            onValueChange={(state) =>
              change({
                ...operation,
                state:
                  state === "off"
                    ? "off"
                    : state === "toggle"
                      ? "toggle"
                      : "on",
              })
            }
          />
        </Field>
      )}
      {operation.type === "control-center-brightness" && (
        <NumberField
          label="Brightness"
          unit="%"
          min={0}
          max={100}
          step={1}
          value={operation.brightness}
          change={(brightness) => change({ ...operation, brightness })}
        />
      )}
      {operation.type === "control-center-temperature" && (
        <>
          <NumberField
            label="Temperature"
            unit="mired"
            min={143}
            max={344}
            step={1}
            value={operation.temperature}
            change={(temperature) => change({ ...operation, temperature })}
          />
        </>
      )}
    </>
  );
}
