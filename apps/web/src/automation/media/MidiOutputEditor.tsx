import { useEffect, useState } from "react";
import type { Stream3Client } from "@stream3/client";
import type { MidiOutput, MidiStatus } from "@stream3/contracts";
import { Field, Input } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { NumberField } from "../../ui/NumberField";
import { Text } from "../../ui/Text";
export function MidiOutputEditor({
  message,
  change,
  client,
  active,
}: {
  message: MidiOutput;
  change: (message: MidiOutput) => void;
  client: Stream3Client;
  active: boolean;
}) {
  const [status, setStatus] = useState<MidiStatus | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!active) return;
    const abort = new AbortController();
    void client
      .request("/api/controls/midi", {}, { signal: abort.signal })
      .then((value) => {
        if (!abort.signal.aborted) setStatus(value.status);
      })
      .catch((cause: unknown) => {
        if (!abort.signal.aborted)
          setError(
            cause instanceof Error ? cause.message : "MIDI outputs unavailable",
          );
      });
    return () => abort.abort();
  }, [client, active]);
  return (
    <>
      {error && (
        <Text tone="danger" role="alert">
          {error}
        </Text>
      )}
      <Field label="MIDI output">
        <Select
          value={message.port}
          options={[
            { value: "", label: "Choose output device" },
            ...(status?.outputs ?? []).map((port) => ({
              value: port.id,
              label: port.name,
            })),
            ...(message.port &&
            !status?.outputs?.some((port) => port.id === message.port)
              ? [{ value: message.port, label: "Disconnected output" }]
              : []),
          ]}
          onValueChange={(port) => change({ ...message, port })}
        />
      </Field>
      <Field label="Message">
        <Select
          value={message.kind}
          options={[
            { value: "note-on", label: "Note on" },
            { value: "note-off", label: "Note off" },
            { value: "control", label: "Control change" },
            { value: "program", label: "Program change" },
            { value: "raw", label: "Raw message" },
            { value: "sysex", label: "System exclusive" },
          ]}
          onValueChange={(kind) => {
            if (
              kind === "note-on" ||
              kind === "note-off" ||
              kind === "control" ||
              kind === "program"
            )
              change({
                port: message.port,
                kind,
                channel: "channel" in message ? message.channel : 1,
                number: "number" in message ? message.number : 0,
                value: "value" in message ? message.value : 0,
              });
            else if (kind === "raw" || kind === "sysex")
              change({
                port: message.port,
                kind,
                data: kind === "sysex" ? [240, 247] : [248],
              });
          }}
        />
      </Field>
      {"data" in message ? (
        <MidiBytesEditor key={message.kind} message={message} change={change} />
      ) : (
        <>
          <NumberField
            label="Channel"
            value={message.channel}
            min={1}
            max={16}
            step={1}
            unit=""
            change={(channel) => change({ ...message, channel })}
          />
          <NumberField
            label={message.kind === "program" ? "Program" : "Note / control"}
            value={message.number}
            min={0}
            max={127}
            step={1}
            unit=""
            change={(number) => change({ ...message, number })}
          />
          {message.kind !== "program" && (
            <NumberField
              label="Value / velocity"
              value={message.value}
              min={0}
              max={127}
              step={1}
              unit=""
              change={(value) => change({ ...message, value })}
            />
          )}
        </>
      )}
    </>
  );
}

function MidiBytesEditor({
  message,
  change,
}: {
  message: Extract<MidiOutput, { data: readonly number[] }>;
  change: (value: MidiOutput) => void;
}) {
  const [text, setText] = useState(message.data.join(" "));
  const data = text.trim().split(/\s+/).filter(Boolean).map(Number);
  const valid =
    data.length > 0 &&
    data.length <= 4096 &&
    data.every((byte) => Number.isInteger(byte) && byte >= 0 && byte <= 255);
  return (
    <Field label="Bytes (decimal)">
      <Input
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          const next = event.target.value
            .trim()
            .split(/\s+/)
            .filter(Boolean)
            .map(Number);
          if (
            next.every(
              (byte) => Number.isInteger(byte) && byte >= 0 && byte <= 255,
            )
          )
            change({ ...message, data: next });
        }}
      />
      {!valid && (
        <Text tone="danger" role="alert">
          Enter up to 4,096 bytes from 0 to 255.
        </Text>
      )}
    </Field>
  );
}
