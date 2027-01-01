import type { AutomationCoreDesktopOperation } from "@stream3/contracts";
import { Field } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { TemplateInput } from "./TemplateInput";
type Operation = Extract<
  AutomationCoreDesktopOperation,
  { type: "voice-command" | "voice-command-state" | "native-inputs" }
>;
export function CoreVoiceEditor({
  operation,
  change,
}: {
  operation: Operation;
  change: (value: AutomationCoreDesktopOperation) => void;
}) {
  if (operation.type === "native-inputs") {
    const voice = operation.configuration.voice ?? {
      enabled: false,
      executable: "",
      model: "",
      language: "auto",
    };
    const set = (next: typeof voice) =>
      change({
        ...operation,
        configuration: { ...operation.configuration, voice: next },
      });
    return (
      <>
        <Field label="Voice recognition">
          <Select
            value={voice.enabled ? "on" : "off"}
            options={[
              { value: "off", label: "Disabled" },
              { value: "on", label: "Local whisper.cpp" },
            ]}
            onValueChange={(value) =>
              set({ ...voice, enabled: value === "on" })
            }
          />
        </Field>
        {voice.enabled && (
          <>
            {(["executable", "model", "language"] as const).map((key) => (
              <Field
                key={key}
                label={
                  key === "executable"
                    ? "whisper-cli path"
                    : key === "model"
                      ? "GGML model path"
                      : "Language"
                }
              >
                <TemplateInput
                  label={key}
                  value={voice[key]}
                  onChange={(value) => set({ ...voice, [key]: value })}
                />
              </Field>
            ))}
          </>
        )}
      </>
    );
  }
  const id =
    operation.type === "voice-command"
      ? operation.configuration.id
      : operation.id;
  const enabled =
    operation.type === "voice-command"
      ? operation.configuration.enabled
      : operation.enabled;
  return (
    <>
      <Field label="Command name">
        <TemplateInput
          label="Command name"
          value={id}
          onChange={(id) =>
            change(
              operation.type === "voice-command"
                ? {
                    ...operation,
                    configuration: { ...operation.configuration, id },
                  }
                : { ...operation, id },
            )
          }
        />
      </Field>
      {operation.type === "voice-command" && (
        <Field label="Exact phrase">
          <TemplateInput
            label="Exact phrase"
            value={operation.configuration.phrase}
            onChange={(phrase) =>
              change({
                ...operation,
                configuration: { ...operation.configuration, phrase },
              })
            }
          />
        </Field>
      )}
      <Field label="State">
        <Select
          value={enabled ? "on" : "off"}
          options={[
            { value: "on", label: "Enabled" },
            { value: "off", label: "Disabled" },
          ]}
          onValueChange={(value) =>
            change(
              operation.type === "voice-command"
                ? {
                    ...operation,
                    configuration: {
                      ...operation.configuration,
                      enabled: value === "on",
                    },
                  }
                : { ...operation, enabled: value === "on" },
            )
          }
        />
      </Field>
    </>
  );
}
