import type { ElgatoStudioOperation } from "@stream3/contracts";
import { Field } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { NumberField } from "../../ui/NumberField";
import { CheckboxField } from "../../ui/Checkbox";
import { automationForm } from "../form.styles";
export function ElgatoStudioEditor({
  operation,
  change,
}: {
  operation: ElgatoStudioOperation;
  change: (operation: ElgatoStudioOperation) => void;
}) {
  if (operation.type === "studio-configure")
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
          unit=""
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
          unit=""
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
      {"state" in operation && (
        <Field
          label={
            operation.type === "studio-recording-state"
              ? "Recording"
              : operation.type === "studio-preview-mute"
                ? "Muted"
                : "Fullscreen"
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
                state: state === "off" || state === "toggle" ? state : "on",
              })
            }
          />
        </Field>
      )}
      {operation.type === "studio-preview-volume" && (
        <>
          <NumberField
            label="Volume"
            min={operation.adjustment ? -100 : 0}
            max={100}
            step={1}
            unit="%"
            value={operation.volume}
            change={(volume) => change({ ...operation, volume })}
          />
          <CheckboxField
            label="Adjust current volume"
            checked={operation.adjustment}
            onCheckedChange={(adjustment) =>
              change({
                ...operation,
                adjustment,
                volume: adjustment
                  ? operation.volume
                  : Math.max(0, operation.volume),
              })
            }
          />
        </>
      )}
    </>
  );
}
