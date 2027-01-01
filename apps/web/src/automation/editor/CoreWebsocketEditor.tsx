import { Field, Input, PasswordInput, Textarea } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { CheckboxField } from "../../ui/Checkbox";
import { NumberField } from "../../ui/NumberField";
import type { CoreWebsocketOperation } from "@stream3/contracts";
import { automationForm } from "../form.styles";
export function CoreWebsocketEditor({
  operation,
  change,
}: {
  operation: CoreWebsocketOperation;
  change: (operation: CoreWebsocketOperation) => void;
}) {
  if (operation.type !== "websocket-configure")
    return (
      <>
        <Field label="Connection ID" layout="row" xstyle={automationForm.field}>
          <Input
            value={operation.id}
            onChange={(event) =>
              change({ ...operation, id: event.target.value })
            }
          />
        </Field>
        {operation.type === "websocket-send" && (
          <>
            <Field label="Peer ID" layout="row" xstyle={automationForm.field}>
              <Input
                value={operation.peerId}
                onChange={(event) =>
                  change({ ...operation, peerId: event.target.value })
                }
                placeholder="Empty sends to all server peers"
              />
            </Field>
            <Field label="Message">
              <Textarea
                value={operation.message}
                onChange={(event) =>
                  change({ ...operation, message: event.target.value })
                }
              />
            </Field>
          </>
        )}
      </>
    );
  const configuration = operation.configuration;
  return (
    <>
      <Field label="Connection ID" layout="row" xstyle={automationForm.field}>
        <Input
          value={configuration.id}
          onChange={(event) =>
            change({
              ...operation,
              configuration: { ...configuration, id: event.target.value },
            })
          }
        />
      </Field>
      <Field label="Mode" layout="row" xstyle={automationForm.field}>
        <Select
          value={configuration.kind}
          options={[
            { value: "client", label: "Client" },
            { value: "server", label: "Local server" },
          ]}
          onValueChange={(kind) =>
            change({
              ...operation,
              configuration:
                kind === "server"
                  ? {
                      id: configuration.id,
                      enabled: configuration.enabled,
                      token: configuration.token,
                      kind: "server",
                      port: 8080,
                    }
                  : {
                      id: configuration.id,
                      enabled: configuration.enabled,
                      token: configuration.token,
                      kind: "client",
                      url: "ws://127.0.0.1:8080",
                      reconnect: true,
                    },
            })
          }
        />
      </Field>
      <CheckboxField
        label="Enabled"
        checked={configuration.enabled}
        onCheckedChange={(enabled) =>
          change({ ...operation, configuration: { ...configuration, enabled } })
        }
      />
      {configuration.kind === "client" ? (
        <>
          <Field label="URL" layout="row" xstyle={automationForm.field}>
            <Input
              value={configuration.url}
              onChange={(event) =>
                change({
                  ...operation,
                  configuration: { ...configuration, url: event.target.value },
                })
              }
            />
          </Field>
          <CheckboxField
            label="Reconnect"
            checked={configuration.reconnect}
            onCheckedChange={(reconnect) =>
              change({
                ...operation,
                configuration: { ...configuration, reconnect },
              })
            }
          />
        </>
      ) : (
        <NumberField
          label="Port"
          unit=""
          min={1024}
          max={65535}
          step={1}
          value={configuration.port}
          change={(port) =>
            change({ ...operation, configuration: { ...configuration, port } })
          }
        />
      )}
      <Field label="Bearer token" layout="row" xstyle={automationForm.field}>
        <PasswordInput
          secretLabel="bearer token"
          value={configuration.token}
          onChange={(event) =>
            change({
              ...operation,
              configuration: { ...configuration, token: event.target.value },
            })
          }
        />
      </Field>
    </>
  );
}
