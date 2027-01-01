import { TemplateInput } from "../editor/TemplateInput";
import { automationForm } from "../form.styles";
import { useEffect, useState } from "react";
import type { Stream3Client } from "@stream3/client";
import type { AutomationAudio, ApiOutput } from "@stream3/contracts";
import { Field, Input } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { SearchPicker } from "../../ui/SearchPicker";
import { NumberField } from "../../ui/NumberField";
import { CheckboxField } from "../../ui/Checkbox";
import { Text } from "../../ui/Text";
export function AutomationAudioEditor({
  operation: op,
  change,
  client,
  active,
}: {
  operation: AutomationAudio;
  change: (op: AutomationAudio) => void;
  client: Stream3Client;
  active: boolean;
}) {
  const [assets, setAssets] = useState<ApiOutput<"/api/audio/list"> | null>(
    null,
  );
  const [voices, setVoices] =
    useState<ApiOutput<"/api/audio/outputs">["voices"]>();
  const [error, setError] = useState("");
  const [outputNotice, setOutputNotice] = useState("");
  const [outputs, setOutputs] = useState<
    readonly { id: string; name: string }[]
  >([]);
  useEffect(() => {
    if (
      !active ||
      (op.type !== "sound" &&
        op.type !== "sound-file" &&
        op.type !== "sound-folder" &&
        op.type !== "speech")
    )
      return;
    const controller = new AbortController();
    void client
      .request("/api/audio/outputs", {}, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) {
          setOutputs(result.lastGoodDevices);
          setVoices(result.voices);
          setOutputNotice(
            result.state === "ready"
              ? ""
              : (result.error ??
                  "Output device discovery is not ready; listed devices may be stale."),
          );
        }
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted)
          setOutputNotice(
            cause instanceof Error
              ? cause.message
              : "Output device discovery failed",
          );
      });
    if (op.type === "speech") return () => controller.abort();
    void client
      .request("/api/audio/list", {}, { signal: controller.signal })
      .then((assets) => {
        if (!controller.signal.aborted) {
          setAssets(assets);
          setError("");
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted)
          setError(
            error instanceof Error ? error.message : "Audio assets unavailable",
          );
      });
    return () => controller.abort();
  }, [client, active, op.type]);
  const choices = [
    { key: "", label: "System default", detail: "" },
    ...(voices ?? []).flatMap((voice, index, all) =>
      all.findIndex((v) => v.name === voice.name) === index
        ? [
            {
              key: voice.name,
              label: voice.name,
              detail: [voice.language, voice.local ? "On device" : "Remote"]
                .filter(Boolean)
                .join(" · "),
            },
          ]
        : [],
    ),
  ];
  return (
    <>
      {outputNotice && (
        <Text tone="muted" size="small">
          {outputNotice}
        </Text>
      )}
      {op.type === "sound" ||
      op.type === "sound-file" ||
      op.type === "sound-folder" ? (
        <>
          {op.type === "sound" && (
            <SearchPicker
              label="Sound asset"
              searchLabel="Search audio assets"
              options={(assets?.assets ?? []).map((item) => ({
                ...item,
                key: item.id,
                label: item.name,
              }))}
              value={(assets?.assets ?? [])
                .map((item) => ({ ...item, key: item.id, label: item.name }))
                .find((item) => item.id === op.assetId)}
              fallback={
                op.assetId ? "Saved audio unavailable" : "Choose an audio asset"
              }
              onSelect={(item) => change({ ...op, assetId: item.id })}
            />
          )}
          {op.type !== "sound" && (
            <Field
              layout="row"
              xstyle={automationForm.field}
              label={op.type === "sound-file" ? "File path" : "Folder path"}
            >
              <TemplateInput
                label="Audio path"
                value={op.path}
                onChange={(path) => change({ ...op, path })}
              />
            </Field>
          )}
          {op.type === "sound-folder" && (
            <CheckboxField
              label="Include subfolders"
              checked={op.recursive}
              onCheckedChange={(recursive) => change({ ...op, recursive })}
            />
          )}
          {op.type !== "sound" && (
            <CheckboxField
              label="Use filename as sound name"
              checked={op.useFilename}
              onCheckedChange={(useFilename) => change({ ...op, useFilename })}
            />
          )}
          <Field layout="row" xstyle={automationForm.field} label="Sound name">
            <TemplateInput
              label="Sound name"
              value={op.name ?? ""}
              onChange={(name) => change({ ...op, name })}
            />
          </Field>
          <CheckboxField
            label="Wait for playback to finish"
            checked={op.wait !== false}
            onCheckedChange={(wait) => change({ ...op, wait })}
          />
          <Field
            layout="row"
            xstyle={automationForm.field}
            label="Output device"
          >
            <Select
              value={op.deviceId}
              options={[
                { value: "", label: "System default" },
                ...outputs
                  .filter((output) => output.id && output.id !== "default")
                  .map((output) => ({ value: output.id, label: output.name })),
                ...(op.deviceId &&
                !outputs.some((output) => output.id === op.deviceId)
                  ? [{ value: op.deviceId, label: "Unavailable output" }]
                  : []),
              ]}
              onValueChange={(deviceId) => change({ ...op, deviceId })}
            />
          </Field>
          {error && (
            <Text role="alert" tone="danger">
              {error}
            </Text>
          )}
        </>
      ) : op.type === "speech" ? (
        <>
          <Field label="Speech text">
            <TemplateInput
              label="Speech text"
              multiline
              value={op.text}
              onChange={(text) => change({ ...op, text })}
            />
          </Field>
          {voices?.length ? (
            <SearchPicker
              label="Voice"
              searchLabel="Find a voice"
              options={choices}
              value={choices.find((v) => v.key === op.voice)}
              fallback={op.voice + " (unavailable)"}
              onSelect={(v) => change({ ...op, voice: v.key })}
            />
          ) : (
            <Field layout="row" xstyle={automationForm.field} label="Voice">
              <Input
                value={op.voice}
                onChange={(e) => change({ ...op, voice: e.target.value })}
              />
            </Field>
          )}
          <Field layout="row" xstyle={automationForm.field} label="Speech name">
            <TemplateInput
              label="Speech name"
              value={op.name ?? ""}
              onChange={(name) => change({ ...op, name })}
            />
          </Field>
          <CheckboxField
            label="Wait for playback to finish"
            checked={op.wait !== false}
            onCheckedChange={(wait) => change({ ...op, wait })}
          />
          <NumberField
            xstyle={automationForm.number}
            label="Speech rate"
            unit="×"
            min={0.1}
            max={3}
            step={0.1}
            value={op.rate}
            change={(rate) => change({ ...op, rate })}
          />
          <NumberField
            xstyle={automationForm.number}
            label="Pitch"
            unit=""
            min={0}
            max={2}
            step={0.1}
            value={op.pitch}
            change={(pitch) => change({ ...op, pitch })}
          />
        </>
      ) : op.type === "voices" ? (
        <NumberField
          xstyle={automationForm.number}
          label="First voice offset"
          unit=""
          min={0}
          max={255}
          step={1}
          value={op.offset ?? 0}
          change={(offset) => change({ ...op, offset })}
        />
      ) : op.type === "stop" || op.type === "speech-stop" ? (
        <Field
          layout="row"
          xstyle={automationForm.field}
          label={op.type === "stop" ? "Sound name" : "Speech name"}
        >
          <TemplateInput
            label={op.type === "stop" ? "Sound name" : "Speech name"}
            value={op.name}
            onChange={(name) => change({ ...op, name })}
          />
        </Field>
      ) : null}
      {"volume" in op && (
        <NumberField
          xstyle={automationForm.number}
          label="Volume"
          unit=""
          min={0}
          max={1}
          step={0.05}
          value={op.volume}
          change={(volume) => change({ ...op, volume })}
        />
      )}
    </>
  );
}
