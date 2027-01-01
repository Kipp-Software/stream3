import { CoreWebsocketEditor } from "./CoreWebsocketEditor";
import { CoreVoiceEditor } from "./CoreVoiceEditor";
import { ProcessWatchEditor } from "./ProcessWatchEditor";
import { type AutomationCoreDesktopOperation } from "@stream3/contracts";
import { TemplateInput } from "./TemplateInput";
import { Field } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { NumberField } from "../../ui/NumberField";
import { Button } from "../../ui/Button";

export function CoreDesktopStepEditor({
  operation,
  change,
}: {
  operation: AutomationCoreDesktopOperation;
  change: (operation: AutomationCoreDesktopOperation) => void;
}) {
  return (
    <>
      {(operation.type === "notification" || operation.type === "prompt") && (
        <Field label="Title">
          <TemplateInput
            label="Title"
            value={operation.title}
            onChange={(title) => change({ ...operation, title })}
          />
        </Field>
      )}
      {operation.type === "notification" && (
        <Field label="Body">
          <TemplateInput
            label="Body"
            multiline
            value={operation.body}
            onChange={(body) => change({ ...operation, body })}
          />
        </Field>
      )}
      {operation.type === "prompt" && (
        <>
          <Field label="Message">
            <TemplateInput
              label="Message"
              value={operation.message}
              onChange={(message) => change({ ...operation, message })}
            />
          </Field>
          <Field label="Initial value">
            <TemplateInput
              label="Initial value"
              value={operation.defaultValue}
              onChange={(defaultValue) =>
                change({ ...operation, defaultValue })
              }
            />
          </Field>
          <NumberField
            label="Timeout"
            value={operation.timeoutMs}
            min={1000}
            max={300000}
            step={1000}
            unit="ms"
            change={(timeoutMs) => change({ ...operation, timeoutMs })}
          />
        </>
      )}
      {operation.type === "native-inputs" && (
        <>
          {(["clipboard", "gamepad", "keyboard", "mouse"] as const).map(
            (key) => (
              <Field
                key={key}
                label={
                  key === "clipboard"
                    ? "Clipboard changes"
                    : key === "gamepad"
                      ? "Controller input"
                      : key === "keyboard"
                        ? "Global keyboard"
                        : "Global mouse"
                }
              >
                <Select
                  value={operation.configuration[key] ? "enabled" : "disabled"}
                  options={[
                    { value: "disabled", label: "Disabled" },
                    { value: "enabled", label: "Enabled" },
                  ]}
                  onValueChange={(value) =>
                    change({
                      ...operation,
                      configuration: {
                        ...operation.configuration,
                        [key]: value === "enabled",
                      },
                    })
                  }
                />
              </Field>
            ),
          )}
        </>
      )}
      {operation.type === "process-watch" && (
        <ProcessWatchEditor
          configuration={operation.configuration}
          change={(configuration) => change({ ...operation, configuration })}
        />
      )}
      {(operation.type === "watch-status" ||
        operation.type === "watch-remove" ||
        operation.type === "process-watch-status" ||
        operation.type === "process-watch-remove") && (
        <Field label="Watcher name">
          <TemplateInput
            label="Watcher name"
            value={operation.id}
            onChange={(id) => change({ ...operation, id })}
          />
        </Field>
      )}
      {operation.type === "keyboard-press" && (
        <>
          <Field label="Key">
            <TemplateInput
              label="Key"
              value={operation.key}
              onChange={(key) => change({ ...operation, key })}
            />
          </Field>
          {(["Ctrl", "Alt", "Shift", "Meta"] as const).map((modifier) => (
            <Field key={modifier} label={modifier}>
              <Select
                value={operation.modifiers.includes(modifier) ? "on" : "off"}
                options={[
                  { value: "off", label: "Off" },
                  { value: "on", label: "On" },
                ]}
                onValueChange={(value) =>
                  change({
                    ...operation,
                    modifiers:
                      value === "on"
                        ? [...new Set([...operation.modifiers, modifier])]
                        : operation.modifiers.filter(
                            (item) => item !== modifier,
                          ),
                  })
                }
              />
            </Field>
          ))}
        </>
      )}
      {(operation.type === "websocket-configure" ||
        operation.type === "websocket-send" ||
        operation.type === "websocket-status") && (
        <CoreWebsocketEditor operation={operation} change={change} />
      )}
      {(operation.type === "voice-command" ||
        operation.type === "voice-command-state" ||
        operation.type === "native-inputs") && (
        <CoreVoiceEditor operation={operation} change={change} />
      )}
      {operation.type === "watch" && (
        <>
          <Field label="Watcher name">
            <TemplateInput
              label="Watcher name"
              value={operation.configuration.id}
              onChange={(id) =>
                change({
                  ...operation,
                  configuration: { ...operation.configuration, id },
                })
              }
            />
          </Field>
          <Field label="Absolute path">
            <TemplateInput
              label="Absolute path"
              value={operation.configuration.path}
              onChange={(path) =>
                change({
                  ...operation,
                  configuration: { ...operation.configuration, path },
                })
              }
            />
          </Field>
          <Field label="Watch">
            <Select
              value={operation.configuration.kind}
              options={[
                { value: "folder", label: "Folder changes" },
                { value: "tail", label: "Appended file lines" },
              ]}
              onValueChange={(value) => {
                if (value === "folder" || value === "tail")
                  change({
                    ...operation,
                    configuration: { ...operation.configuration, kind: value },
                  });
              }}
            />
          </Field>
          <Field label="State">
            <Select
              value={operation.configuration.enabled ? "enabled" : "disabled"}
              options={[
                { value: "enabled", label: "Enabled" },
                { value: "disabled", label: "Disabled" },
              ]}
              onValueChange={(value) =>
                change({
                  ...operation,
                  configuration: {
                    ...operation.configuration,
                    enabled: value === "enabled",
                  },
                })
              }
            />
          </Field>
        </>
      )}
      {"path" in operation && (
        <Field label="Absolute file path">
          <TemplateInput
            label="Absolute file path"
            value={operation.path}
            onChange={(path) => change({ ...operation, path })}
          />
        </Field>
      )}
      {operation.type === "file-random" && (
        <NumberField
          label="Lines"
          value={operation.count}
          min={1}
          max={100}
          step={1}
          unit=""
          change={(count) => change({ ...operation, count })}
        />
      )}
      {operation.type === "file-line" && (
        <NumberField
          label="Line (from 0)"
          value={operation.line}
          min={0}
          max={1000000}
          step={1}
          unit=""
          change={(line) => change({ ...operation, line })}
        />
      )}
      {operation.type === "file-write" && (
        <>
          <Field label="Text">
            <TemplateInput
              label="Text"
              multiline
              value={operation.text}
              onChange={(text) => change({ ...operation, text })}
            />
          </Field>
          <Field label="Write mode">
            <Select
              value={operation.append ? "append" : "replace"}
              options={[
                { value: "replace", label: "Replace contents" },
                { value: "append", label: "Append" },
              ]}
              onValueChange={(value) =>
                change({ ...operation, append: value === "append" })
              }
            />
          </Field>
        </>
      )}
      {operation.type === "udp" && (
        <>
          <Field label="Host">
            <TemplateInput
              label="Host"
              value={operation.host}
              onChange={(host) => change({ ...operation, host })}
            />
          </Field>
          <NumberField
            label="Port"
            value={operation.port}
            min={1}
            max={65535}
            step={1}
            unit=""
            change={(port) => change({ ...operation, port })}
          />
          <Field label="Delivery">
            <Select
              value={operation.broadcast ? "broadcast" : "unicast"}
              options={[
                { value: "unicast", label: "Unicast" },
                { value: "broadcast", label: "Broadcast" },
              ]}
              onValueChange={(value) =>
                change({ ...operation, broadcast: value === "broadcast" })
              }
            />
          </Field>
          <Field label="Payload">
            <TemplateInput
              label="Payload"
              multiline
              value={operation.payload}
              onChange={(payload) => change({ ...operation, payload })}
            />
          </Field>
        </>
      )}
      {operation.type === "program" && (
        <>
          <Field label="Executable">
            <TemplateInput
              label="Executable"
              value={operation.executable}
              onChange={(executable) => change({ ...operation, executable })}
            />
          </Field>
          <Field label="Working directory">
            <TemplateInput
              label="Working directory"
              value={operation.directory}
              onChange={(directory) => change({ ...operation, directory })}
            />
          </Field>
          {operation.args.map((argument, index) => (
            <Field key={index} label={`Argument ${index + 1}`}>
              <TemplateInput
                label={`Argument ${index + 1}`}
                value={argument}
                onChange={(value) =>
                  change({
                    ...operation,
                    args: operation.args.map((old, i) =>
                      i === index ? value : old,
                    ),
                  })
                }
              />
              <Button
                size="small"
                variant="quiet"
                onClick={() =>
                  change({
                    ...operation,
                    args: operation.args.filter((_, i) => i !== index),
                  })
                }
              >
                Remove argument {index + 1}
              </Button>
            </Field>
          ))}
          <Button
            size="small"
            disabled={operation.args.length >= 64}
            onClick={() =>
              change({ ...operation, args: [...operation.args, ""] })
            }
          >
            Add argument
          </Button>
          <NumberField
            label="Timeout"
            value={operation.timeoutMs}
            min={1}
            max={300000}
            step={1000}
            unit="ms"
            change={(timeoutMs) => change({ ...operation, timeoutMs })}
          />
        </>
      )}
    </>
  );
}
