import type { WaveLinkOperation } from "@stream3/contracts";
import { Field, Input } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { NumberField } from "../../ui/NumberField";
import { CheckboxField } from "../../ui/Checkbox";
import { automationForm } from "../form.styles";
export function ElgatoWaveLinkEditor({
  operation,
  change,
}: {
  operation: WaveLinkOperation;
  change: (operation: WaveLinkOperation) => void;
}) {
  if (operation.type === "wave-link-configure")
    return (
      <>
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
        <NumberField
          label="Port"
          min={1024}
          max={65535}
          step={1}
          value={operation.configuration.port}
          change={(port) =>
            change({
              ...operation,
              configuration: { ...operation.configuration, port },
            })
          }
        />
        <NumberField
          label="Current revision"
          min={0}
          max={Number.MAX_SAFE_INTEGER}
          step={1}
          value={operation.expectedRevision}
          change={(expectedRevision) =>
            change({ ...operation, expectedRevision })
          }
        />
        <CheckboxField
          label="Level meter events"
          checked={operation.configuration.meters}
          onCheckedChange={(meters) =>
            change({
              ...operation,
              configuration: { ...operation.configuration, meters },
            })
          }
        />
      </>
    );
  return (
    <>
      {"identifier" in operation && (
        <Field label="Resource ID" layout="row" xstyle={automationForm.field}>
          <Input
            value={operation.identifier}
            onChange={(event) =>
              change({ ...operation, identifier: event.target.value })
            }
          />
        </Field>
      )}

      {"filterId" in operation && (
        <Field label="Filter ID" layout="row" xstyle={automationForm.field}>
          <Input
            value={operation.filterId}
            onChange={(event) =>
              change({ ...operation, filterId: event.target.value })
            }
          />
        </Field>
      )}
      {"mixer" in operation && (
        <Field label="Mix" layout="row" xstyle={automationForm.field}>
          <Select
            value={operation.mixer}
            options={[
              { value: "com.elgato.mix.local", label: "Monitor" },
              { value: "com.elgato.mix.stream", label: "Stream" },
            ]}
            onValueChange={(mixer) =>
              change({
                ...operation,
                mixer:
                  mixer === "com.elgato.mix.stream"
                    ? mixer
                    : "com.elgato.mix.local",
              })
            }
          />
        </Field>
      )}
      {"state" in operation && (
        <Field
          label={
            operation.type === "wave-link-filter-set"
              ? "Filter enabled"
              : operation.type === "wave-link-filter-bypass"
                ? "Bypass"
                : "Muted"
          }
          layout="row"
          xstyle={automationForm.field}
        >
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
                  state === "off" ? state : state === "toggle" ? state : "on",
              })
            }
          />
        </Field>
      )}
      {"value" in operation && (
        <>
          <NumberField
            label={
              operation.type === "wave-link-microphone-gain"
                ? "Gain"
                : operation.type === "wave-link-microphone-balance"
                  ? "Mic/PC balance"
                  : "Output volume"
            }
            unit={
              operation.type === "wave-link-microphone-balance"
                ? "%"
                : undefined
            }
            min={"adjustment" in operation && operation.adjustment ? -1 : 0}
            max={operation.type === "wave-link-microphone-balance" ? 100 : 1}
            step={operation.type === "wave-link-microphone-balance" ? 1 : 0.01}
            value={operation.value}
            change={(value) => change({ ...operation, value })}
          />
          {operation.type === "wave-link-microphone-output-volume" && (
            <CheckboxField
              label="Adjust current volume"
              checked={operation.adjustment}
              onCheckedChange={(adjustment) =>
                change({ ...operation, adjustment })
              }
            />
          )}
        </>
      )}
      {"volume" in operation && (
        <>
          <NumberField
            label="Volume"
            unit="%"
            min={operation.adjustment ? -100 : 0}
            max={100}
            step={1}
            value={operation.volume}
            change={(volume) => change({ ...operation, volume })}
          />
          <CheckboxField
            label="Adjust current volume"
            checked={operation.adjustment}
            onCheckedChange={(adjustment) =>
              change({ ...operation, adjustment })
            }
          />
        </>
      )}
    </>
  );
}
