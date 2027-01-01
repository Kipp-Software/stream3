import { useEffect, useState } from "react";
import type { Stream3Client } from "@stream3/client";
import type {
  ApiOutput,
  AutomationControl,
  StreamDeckOperation,
} from "@stream3/contracts";
import { Button } from "../../ui/Button";
import { Field, Input } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { Text } from "../../ui/Text";
import { automationForm } from "../form.styles";
function ProfileFields({
  operation,
  change,
  client,
}: {
  operation: Extract<StreamDeckOperation, { deviceId: string }>;
  change: (operation: StreamDeckOperation) => void;
  client?: Stream3Client;
}) {
  const [decks, setDecks] = useState<
    ApiOutput<"/api/controls/stream-deck/keys">["decks"]
  >([]);
  const [pending, setPending] = useState(true);
  const [error, setError] = useState("");
  const [request, refresh] = useState(0);
  useEffect(() => {
    if (!client) return;
    const controller = new AbortController();
    void client
      .request(
        "/api/controls/stream-deck/keys",
        {},
        { signal: controller.signal },
      )
      .then(({ decks }) => {
        if (!controller.signal.aborted) setDecks(decks);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setDecks([]);
          setError("Could not refresh Stream Deck devices.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setPending(false);
      });
    return () => controller.abort();
  }, [request, client]);
  const deck = decks.find((d) => d.controlId === operation.controlId);
  const devices = deck?.devices ?? [];
  const selected = devices.find((d) => d.id === operation.deviceId);
  const profiles = (deck?.profiles ?? []).filter(
    (p) => p.deviceType === selected?.type,
  );
  return (
    <>
      <Field label="Device" layout="row" xstyle={automationForm.field}>
        {client ? (
          <Select
            aria-label="Stream Deck device"
            disabled={pending}
            value={operation.deviceId}
            options={[
              { value: "", label: "Choose a device" },
              ...(operation.deviceId && !selected
                ? [
                    {
                      value: operation.deviceId,
                      label: "Unavailable (" + operation.deviceId + ")",
                    },
                  ]
                : []),
              ...devices.map((d) => ({
                value: d.id,
                label: (d.name || "Stream Deck") + " · " + d.id,
              })),
            ]}
            onValueChange={(deviceId) => change({ ...operation, deviceId })}
          />
        ) : (
          <Input
            value={operation.deviceId}
            maxLength={100}
            onChange={(event) =>
              change({ ...operation, deviceId: event.target.value })
            }
          />
        )}
      </Field>
      {operation.type === "stream-deck-profile" && (
        <>
          <Field label="Profile" layout="row" xstyle={automationForm.field}>
            {client ? (
              <Select
                aria-label="Bundled profile"
                value={operation.profile}
                disabled={pending}
                options={[
                  { value: "", label: "Choose a bundled profile" },
                  ...(operation.profile &&
                  !profiles.some((p) => p.name === operation.profile)
                    ? [
                        {
                          value: operation.profile,
                          label: "Unavailable (" + operation.profile + ")",
                        },
                      ]
                    : []),
                  ...profiles.map((p) => ({ value: p.name, label: p.name })),
                ]}
                onValueChange={(profile) => change({ ...operation, profile })}
              />
            ) : (
              <Input
                value={operation.profile}
                maxLength={100}
                onChange={(event) =>
                  change({ ...operation, profile: event.target.value })
                }
              />
            )}
          </Field>
          <Field label="Page" layout="row" xstyle={automationForm.field}>
            <Input
              aria-label="Profile page"
              type="number"
              min={0}
              max={255}
              step={1}
              placeholder="Last open page"
              value={operation.page ?? ""}
              onChange={(event) => {
                const { page: _, ...target } = operation;
                if (!event.target.value) change(target);
                else if (event.target.validity.valid)
                  change({ ...target, page: event.target.valueAsNumber });
              }}
            />
          </Field>
          <Text tone="muted" size="caption">
            {client && selected && !profiles.length
              ? "Bundle a profile for this device with the Stream Deck adapter. "
              : ""}
            Page 0 is the first page. Leave blank to reopen the last page.
          </Text>
        </>
      )}
      {error && (
        <Text tone="danger" size="caption">
          {error}
        </Text>
      )}
      {client && (
        <Button
          disabled={pending}
          onClick={() => {
            setPending(true);
            setError("");
            refresh((n) => n + 1);
          }}
        >
          Refresh devices
        </Button>
      )}
    </>
  );
}
export function ElgatoStreamDeckEditor({
  operation,
  change,
  client,
}: {
  operation: StreamDeckOperation;
  change: (operation: StreamDeckOperation) => void;
  client?: Stream3Client;
}) {
  const [controls, setControls] = useState<readonly AutomationControl[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!client) return;
    const abort = new AbortController();
    void client
      .request("/api/controls/list", {}, { signal: abort.signal })
      .then(
        (result) => {
          if (!abort.signal.aborted) {
            setControls(result.controls);
            setError("");
          }
        },
        (cause) => {
          if (!abort.signal.aborted)
            setError(
              cause instanceof Error
                ? cause.message
                : "Could not load control connections.",
            );
        },
      );
    return () => abort.abort();
  }, [client]);
  return (
    <>
      <Field label="Connection" layout="row" xstyle={automationForm.field}>
        {client ? (
          <Select
            aria-label="Stream Deck connection"
            value={operation.controlId}
            options={[
              { value: "", label: "Choose a control connection" },
              ...(operation.controlId &&
              !controls.some((item) => item.id === operation.controlId)
                ? [
                    {
                      value: operation.controlId,
                      label: `Unavailable (${operation.controlId})`,
                    },
                  ]
                : []),
              ...controls.map((item) => ({ value: item.id, label: item.name })),
            ]}
            onValueChange={(controlId) => change({ ...operation, controlId })}
          />
        ) : (
          <Input
            value={operation.controlId}
            placeholder="Control connection ID"
            onChange={(event) =>
              change({ ...operation, controlId: event.target.value })
            }
          />
        )}
      </Field>
      {error && (
        <Text tone="danger" size="caption">
          {error}
        </Text>
      )}
      {"deviceId" in operation && (
        <ProfileFields operation={operation} change={change} client={client} />
      )}
      {"buttonId" in operation && (
        <Field label="Button ID" layout="row" xstyle={automationForm.field}>
          <Input
            value={operation.buttonId}
            placeholder="ID from the Stream Deck key settings"
            onChange={(event) =>
              change({ ...operation, buttonId: event.target.value })
            }
          />
        </Field>
      )}
      {"state" in operation && (
        <Field label="State" layout="row" xstyle={automationForm.field}>
          <Select
            value={String(operation.state)}
            options={[
              { value: "0", label: "First" },
              { value: "1", label: "Second" },
            ]}
            onValueChange={(state) =>
              change({ ...operation, state: state === "1" ? 1 : 0 })
            }
          />
        </Field>
      )}
      {(operation.type === "stream-deck-title" ||
        operation.type === "stream-deck-assign") && (
        <Field label="Title" layout="row" xstyle={automationForm.field}>
          <Input
            value={operation.title}
            maxLength={200}
            onChange={(event) =>
              change({ ...operation, title: event.target.value })
            }
          />
        </Field>
      )}
      {(operation.type === "stream-deck-background" ||
        operation.type === "stream-deck-assign") && (
        <>
          <Field label="Image" layout="row" xstyle={automationForm.field}>
            <Input
              value={operation.image}
              maxLength={10000}
              placeholder="Path, URL, SVG or image data URI"
              onChange={(event) =>
                change({ ...operation, image: event.target.value })
              }
            />
          </Field>
          <Field label="Color" layout="row" xstyle={automationForm.field}>
            <Input
              value={operation.color}
              placeholder="#202020"
              onChange={(event) =>
                change({ ...operation, color: event.target.value })
              }
            />
          </Field>
        </>
      )}
      {operation.type === "stream-deck-value" && (
        <>
          <Field label="Value" layout="row" xstyle={automationForm.field}>
            <Input
              value={operation.value}
              maxLength={200}
              onChange={(event) =>
                change({ ...operation, value: event.target.value })
              }
            />
          </Field>
        </>
      )}
    </>
  );
}
