import {
  cameraHubReads,
  cameraHubWebcamNumbers,
  cameraHubWebcamChoices,
  cameraHubWebcamStates,
  cameraHubPrompterNumbers,
  cameraHubPrompterChoices,
  cameraHubPrompterStates,
  type CameraHubOperation,
} from "@stream3/contracts";
import { Field, Input } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { NumberField } from "../../ui/NumberField";
import { CheckboxField } from "../../ui/Checkbox";
import { automationForm } from "../form.styles";
const label = (value: string) =>
  value.replaceAll("-", " ").replace(/^./, (s) => s.toUpperCase());
export function ElgatoCameraHubEditor({
  operation,
  change,
}: {
  operation: CameraHubOperation;
  change: (operation: CameraHubOperation) => void;
}) {
  if (operation.type === "camera-hub-configure")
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
      </>
    );
  const propertyChoices =
    operation.type === "camera-hub-webcam-number"
      ? cameraHubWebcamNumbers
      : operation.type === "camera-hub-webcam-choice"
        ? cameraHubWebcamChoices
        : operation.type === "camera-hub-webcam-state"
          ? cameraHubWebcamStates
          : operation.type === "camera-hub-prompter-number"
            ? cameraHubPrompterNumbers
            : operation.type === "camera-hub-prompter-choice"
              ? cameraHubPrompterChoices
              : operation.type === "camera-hub-prompter-state"
                ? cameraHubPrompterStates
                : [];
  return (
    <>
      {operation.type === "camera-hub-read" && (
        <Field label="Read" layout="row" xstyle={automationForm.field}>
          <Select
            value={operation.resource}
            options={cameraHubReads.map((value) => ({
              value,
              label: label(value),
            }))}
            onValueChange={(value) => {
              const resource = cameraHubReads.find((item) => item === value);
              if (resource) change({ ...operation, resource });
            }}
          />
        </Field>
      )}
      {"property" in operation && (
        <Field label="Property" layout="row" xstyle={automationForm.field}>
          <Select
            value={operation.property}
            options={propertyChoices.map((value) => ({
              value,
              label: label(value),
            }))}
            onValueChange={(value) => {
              switch (operation.type) {
                case "camera-hub-webcam-number": {
                  const property = cameraHubWebcamNumbers.find(
                    (item) => item === value,
                  );
                  if (property) change({ ...operation, property });
                  break;
                }
                case "camera-hub-webcam-choice": {
                  const property = cameraHubWebcamChoices.find(
                    (item) => item === value,
                  );
                  if (property) change({ ...operation, property });
                  break;
                }
                case "camera-hub-webcam-state": {
                  const property = cameraHubWebcamStates.find(
                    (item) => item === value,
                  );
                  if (property) change({ ...operation, property });
                  break;
                }
                case "camera-hub-prompter-number": {
                  const property = cameraHubPrompterNumbers.find(
                    (item) => item === value,
                  );
                  if (property) change({ ...operation, property });
                  break;
                }
                case "camera-hub-prompter-choice": {
                  const property = cameraHubPrompterChoices.find(
                    (item) => item === value,
                  );
                  if (property) change({ ...operation, property });
                  break;
                }
                case "camera-hub-prompter-state": {
                  const property = cameraHubPrompterStates.find(
                    (item) => item === value,
                  );
                  if (property) change({ ...operation, property });
                  break;
                }
              }
            }}
          />
        </Field>
      )}
      {operation.type === "camera-hub-webcam-choice" &&
      ["anti-flicker", "noise-reduction"].includes(operation.property) ? (
        <Field label="Option" layout="row" xstyle={automationForm.field}>
          <Select
            value={String(operation.value)}
            options={(operation.property === "anti-flicker"
              ? ["Off", "50 Hz", "60 Hz"]
              : ["Off", "On", "Light", "Medium", "High"]
            ).map((label, index) => ({ label, value: String(index) }))}
            onValueChange={(value) =>
              change({ ...operation, value: Number(value) })
            }
          />
        </Field>
      ) : (
        "value" in operation && (
          <NumberField
            label={
              operation.type.endsWith("-choice")
                ? "Option index"
                : operation.type === "camera-hub-prompter-chapter"
                  ? "Chapter index"
                  : "Value"
            }
            min={"adjustment" in operation ? -1e9 : 0}
            max={1e9}
            unit=""
            step={1}
            value={operation.value}
            change={(value) => change({ ...operation, value })}
          />
        )
      )}
      {"adjustment" in operation && (
        <CheckboxField
          label="Adjust current value"
          checked={operation.adjustment}
          onCheckedChange={(adjustment) => change({ ...operation, adjustment })}
        />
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
            onValueChange={(value) =>
              change({
                ...operation,
                state:
                  value === "off"
                    ? "off"
                    : value === "toggle"
                      ? "toggle"
                      : "on",
              })
            }
          />
        </Field>
      )}

      {operation.type === "camera-hub-prompter-script" && (
        <Field label="Script ID" layout="row" xstyle={automationForm.field}>
          <Input
            value={operation.uniqueId}
            onChange={(event) =>
              change({ ...operation, uniqueId: event.target.value })
            }
          />
        </Field>
      )}
      {operation.type === "camera-hub-prompter-chapter-skip" && (
        <Field label="Direction" layout="row" xstyle={automationForm.field}>
          <Select
            value={operation.direction}
            options={[
              { value: "forward", label: "Forward" },
              { value: "backward", label: "Backward" },
            ]}
            onValueChange={(value) =>
              change({
                ...operation,
                direction: value === "backward" ? "backward" : "forward",
              })
            }
          />
        </Field>
      )}
    </>
  );
}
