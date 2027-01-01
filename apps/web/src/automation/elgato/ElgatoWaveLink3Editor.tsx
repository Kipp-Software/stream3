import type { WaveLink3Operation } from "@stream3/contracts";
import { Field, Input } from "../../ui/Field";
import { NumberField } from "../../ui/NumberField";
import { CheckboxField } from "../../ui/Checkbox";
import { Select } from "../../ui/Select";
import { automationForm } from "../form.styles";
export function ElgatoWaveLink3Editor({
  operation,
  change,
}: {
  operation: WaveLink3Operation;
  change: (operation: WaveLink3Operation) => void;
}) {
  return (
    <>
      {"expectedRevision" in operation && (
        <NumberField
          label="Configuration revision"
          value={operation.expectedRevision}
          min={0}
          max={2147483647}
          unit=""
          step={1}
          change={(expectedRevision) =>
            change({ ...operation, expectedRevision })
          }
        />
      )}
      {operation.type === "wave-link-3-configure" && (
        <>
          <NumberField
            label="Local port"
            value={operation.configuration.port}
            min={1024}
            max={65535}
            step={1}
            unit=""
            change={(port) =>
              change({
                ...operation,
                configuration: { ...operation.configuration, port },
              })
            }
          />
          <CheckboxField
            label="Enabled"
            checked={operation.configuration.enabled}
            onCheckedChange={(enabled) =>
              change({
                ...operation,
                configuration: { ...operation.configuration, enabled },
              })
            }
          />
          <CheckboxField
            label="Focused application events"
            checked={operation.configuration.focusedApp}
            onCheckedChange={(focusedApp) =>
              change({
                ...operation,
                configuration: { ...operation.configuration, focusedApp },
              })
            }
          />
          <CheckboxField
            label="Audio meter events"
            checked={operation.configuration.meters}
            onCheckedChange={(meters) =>
              change({
                ...operation,
                configuration: { ...operation.configuration, meters },
              })
            }
          />
        </>
      )}
      {"channelId" in operation && (
        <Field label="Channel ID" layout="row" xstyle={automationForm.field}>
          <Input
            value={operation.channelId}
            onChange={(event) =>
              change({ ...operation, channelId: event.target.value })
            }
          />
        </Field>
      )}
      {"deviceId" in operation && (
        <Field label="Device ID" layout="row" xstyle={automationForm.field}>
          <Input
            value={operation.deviceId}
            onChange={(event) =>
              change({ ...operation, deviceId: event.target.value })
            }
          />
        </Field>
      )}
      {"inputId" in operation && (
        <Field label="Input ID" layout="row" xstyle={automationForm.field}>
          <Input
            value={operation.inputId}
            onChange={(event) =>
              change({ ...operation, inputId: event.target.value })
            }
          />
        </Field>
      )}
      {"outputId" in operation && (
        <Field label="Output ID" layout="row" xstyle={automationForm.field}>
          <Input
            value={operation.outputId}
            onChange={(event) =>
              change({ ...operation, outputId: event.target.value })
            }
          />
        </Field>
      )}
      {"mixId" in operation && (
        <Field label="Mix ID" layout="row" xstyle={automationForm.field}>
          <Input
            value={operation.mixId}
            onChange={(event) =>
              change({ ...operation, mixId: event.target.value })
            }
          />
        </Field>
      )}
      {"effectId" in operation && (
        <Field label="Effect ID" layout="row" xstyle={automationForm.field}>
          <Input
            value={operation.effectId}
            onChange={(event) =>
              change({ ...operation, effectId: event.target.value })
            }
          />
        </Field>
      )}
      {"appId" in operation && (
        <Field
          label="Application ID"
          layout="row"
          xstyle={automationForm.field}
        >
          <Input
            value={operation.appId}
            onChange={(event) =>
              change({ ...operation, appId: event.target.value })
            }
          />
        </Field>
      )}
      {"state" in operation && (
        <Field label="State" layout="row" xstyle={automationForm.field}>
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
                  state === "on" ? "on" : state === "off" ? "off" : "toggle",
              })
            }
          />
        </Field>
      )}
      {"value" in operation && (
        <NumberField
          label={
            operation.type === "wave-link-3-input-gain"
              ? "Normalized gain"
              : operation.type === "wave-link-3-input-balance"
                ? "Microphone / PC balance"
                : "Volume"
          }
          value={operation.value}
          min={"adjustment" in operation && operation.adjustment ? -100 : 0}
          max={100}
          unit="%"
          change={(value) => change({ ...operation, value })}
        />
      )}
      {"adjustment" in operation && (
        <CheckboxField
          label="Adjust current volume"
          checked={operation.adjustment}
          onCheckedChange={(adjustment) => change({ ...operation, adjustment })}
        />
      )}
      {"dsp" in operation && (
        <CheckboxField
          label="Hardware DSP effect"
          checked={operation.dsp}
          onCheckedChange={(dsp) => change({ ...operation, dsp })}
        />
      )}
    </>
  );
}
