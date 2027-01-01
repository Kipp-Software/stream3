import type { Stream3Client } from "@stream3/client";
import type { ApiOutput } from "@stream3/contracts";
import { useEffect, useState } from "react";
import { Select } from "../ui/Select";
import { Text } from "../ui/Text";
import { Button } from "../ui/Button";
import { ActionGroup } from "../ui/ActionGroup";

type Keys = ApiOutput<"/api/controls/stream-deck/keys">["keys"];
export function StreamDeckKey({
  client,
  label,
  value,
  change,
  disabled,
}: {
  client: Stream3Client;
  label: string;
  value: string;
  change: (value: string) => void;
  disabled: boolean;
}) {
  const [keys, setKeys] = useState<Keys>([]);
  const [request, refresh] = useState(0);
  const [pending, setPending] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void client
      .request(
        "/api/controls/stream-deck/keys",
        {},
        { signal: controller.signal },
      )
      .then(({ keys }) => {
        if (!controller.signal.aborted) setKeys(keys);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setKeys([]);
          setError("Could not load visible Stream Deck keys.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setPending(false);
      });
    return () => controller.abort();
  }, [client, request]);
  const options = keys.map((key) => ({
    label: [key.name, key.buttonId, key.actionId].filter(Boolean).join(" · "),
    value: JSON.stringify([key.controlId, key.buttonId]),
  }));
  const missing = !!value && !options.some((item) => item.value === value);
  return (
    <>
      <Select
        aria-label={label}
        value={value}
        disabled={disabled || pending}
        filterLabel={options.length > 8 ? "Search Stream Deck keys" : undefined}
        options={[
          { label: pending ? "Checking keys…" : "Choose a key", value: "" },
          ...options,
          ...(missing ? [{ value, label: "Saved key unavailable" }] : []),
        ]}
        onValueChange={change}
      />
      <ActionGroup>
        <Button
          size="small"
          disabled={disabled || pending}
          onClick={() => {
            setPending(true);
            setError("");
            refresh((n) => n + 1);
          }}
        >
          Refresh keys
        </Button>
        {error ? (
          <Text role="alert" tone="danger" size="small">
            {error}
          </Text>
        ) : (
          !pending &&
          (missing || !keys.length) && (
            <Text size="small" tone="muted">
              Connect the Stream Deck adapter and show its selector key, then
              refresh.
            </Text>
          )
        )}
      </ActionGroup>
    </>
  );
}
