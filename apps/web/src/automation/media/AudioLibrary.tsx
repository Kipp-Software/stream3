import * as stylex from "@stylexjs/stylex";
import {
  Volume2,
  Upload,
  Play,
  Square,
  Pencil,
  Archive,
  RotateCcw,
  RefreshCw,
  Check,
  X,
} from "lucide-react";
import { automationForm } from "../form.styles";
import { sharingStyles } from "../sharing/sharing.styles";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Stream3Client } from "@stream3/client";
import type { ApiOutput } from "@stream3/contracts";
import { Select } from "../../ui/Select";
import { NumberField } from "../../ui/NumberField";
import { focusInlineInput, Field, Input } from "../../ui/Field";
import { SharingSection } from "../sharing/SharingWorkspace";
import { Button, IconButton } from "../../ui/Button";
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "../../ui/Collapsible";
import { Text } from "../../ui/Text";
import { Section } from "../../ui/Section";
export function AutomationAudioLibrary({
  client,
  active,
  disabled,
  embedded = false,
}: {
  client: Stream3Client;
  active: boolean;
  disabled: boolean;
  embedded?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<ApiOutput<"/api/audio/list"> | null>(null);
  const [expanded, setExpanded] = useState(embedded);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [outputNotice, setOutputNotice] = useState("");
  const [outcomes, setOutcomes] = useState<
    ApiOutput<"/api/audio/outcomes">["outcomes"]
  >([]);
  const receiveOutputs = (result: ApiOutput<"/api/audio/outputs">) => {
    setOutputs(result.lastGoodDevices);
    setOutputNotice(
      result.state === "ready"
        ? ""
        : (result.error ??
            "Output discovery is not ready; listed devices may be stale."),
    );
  };
  const [volume, setVolume] = useState(1);
  const [deviceId, setDeviceId] = useState("");
  const [outputs, setOutputs] = useState<
    readonly { id: string; name: string }[]
  >([]);
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(
    null,
  );
  const [preview, setPreview] = useState<{
    id: string;
    assetId: string;
  } | null>(null);
  const previewRef = useRef<{
    id: string;
    assetId: string;
    controller: AbortController;
  } | null>(null);
  const stopPreview = useCallback(() => {
    const current = previewRef.current;
    if (!current) return;
    previewRef.current = null;
    current.controller.abort();
    setPreview(null);
    void client
      .request("/api/audio/stop-preview", { id: current.id })
      .catch(() => {});
  }, [client]);
  useEffect(() => {
    if (!active || disabled) stopPreview();
    return () => {
      const current = previewRef.current;
      if (current) {
        previewRef.current = null;
        setPreview(null);
        current.controller.abort();
        void client
          .request("/api/audio/stop-preview", { id: current.id })
          .catch(() => {});
      }
    };
  }, [active, disabled, client, stopPreview]);
  const mutate = async (operation: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await operation();
      setState(await client.request("/api/audio/list", {}));
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not update sound",
      );
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (!active || !expanded) return;
    const controller = new AbortController();
    void client
      .request("/api/audio/outputs", {}, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) receiveOutputs(result);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted)
          setOutputNotice(
            cause instanceof Error ? cause.message : "Output discovery failed",
          );
      });
    let refreshingOutcomes = false;
    const refreshOutcomes = async () => {
      if (refreshingOutcomes || controller.signal.aborted) return;
      refreshingOutcomes = true;
      try {
        const result = await client.request(
          "/api/audio/outcomes",
          {},
          { signal: controller.signal },
        );
        if (!controller.signal.aborted) setOutcomes(result.outcomes);
      } catch {
        /* Keep the last observed outcomes during a transport failure. */
      } finally {
        refreshingOutcomes = false;
      }
    };
    void refreshOutcomes();
    const timer = setInterval(() => {
      void refreshOutcomes();
    }, 5000);
    void client
      .request("/api/audio/list", {}, { signal: controller.signal })
      .then((state) => {
        if (!controller.signal.aborted) {
          setState(state);
          setError("");
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted)
          setError(
            error instanceof Error
              ? error.message
              : "Audio library unavailable",
          );
      });
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [client, active, expanded]);
  return (
    <SharingSection
      embedded={embedded}
      title={
        <span {...stylex.props(sharingStyles.heading)}>
          <Volume2 size={15} />
          Sound library
        </span>
      }
      hint={`${(state?.assets.length ?? 0) + (state?.archived?.length ?? 0)} / 256 sounds`}
      expanded={expanded}
      onExpandedChange={setExpanded}
    >
      <div {...stylex.props(sharingStyles.heading)}>
        <Button
          loading={busy}
          size="small"
          disabled={
            disabled ||
            busy ||
            (state ? state.assets.length + (state.archived?.length ?? 0) : 0) >=
              256
          }
          onClick={() => input.current?.click()}
        >
          <Upload size={13} />
          Upload sound
        </Button>
        <Text tone="muted" size="small">
          {(state?.assets.length ?? 0) + (state?.archived?.length ?? 0)} / 256
          sounds
        </Text>
      </div>
      <Text tone="muted" size="small">
        Audio files up to 10 MB / 256 sounds / 512 MB including archived
      </Text>
      <Text tone="muted" size="small">
        Local playback uses this computer’s output. Capture that output in a
        scene for the audience to hear it.
      </Text>
      {outputNotice && (
        <Text tone="muted" size="small">
          {outputNotice}
        </Text>
      )}
      {outcomes.length > 0 && (
        <Section title="Recent playback outcomes" open={false}>
          {outcomes
            .slice(-8)
            .reverse()
            .map((outcome, index) => (
              <Text
                key={`${outcome.id}:${outcome.finishedAt}:${index}`}
                tone="muted"
                size="small"
              >
                {outcome.id}: {outcome.outcome}
                {outcome.background ? " (background)" : ""}
                {outcome.error ? ` — ${outcome.error}` : ""}
              </Text>
            ))}
        </Section>
      )}
      <div>
        <NumberField
          xstyle={automationForm.number}
          label="Preview volume"
          unit="%"
          min={0}
          max={100}
          step={5}
          value={volume * 100}
          change={(value) => setVolume(value / 100)}
        />
        <Field layout="row" xstyle={automationForm.field} label="Output device">
          <div {...stylex.props(sharingStyles.toolbar)}>
            <span {...stylex.props(sharingStyles.content)}>
              <Select
                aria-label="Preview output device"
                value={deviceId}
                options={[
                  { value: "", label: "System default" },
                  ...outputs
                    .filter((output) => output.id && output.id !== "default")
                    .map((output) => ({
                      value: output.id,
                      label: output.name,
                    })),
                  ...(deviceId &&
                  !outputs.some((output) => output.id === deviceId)
                    ? [{ value: deviceId, label: "Unavailable output" }]
                    : []),
                ]}
                onValueChange={setDeviceId}
              />
            </span>
            <IconButton
              variant="quiet"
              label="Refresh output devices"
              disabled={disabled}
              onClick={() =>
                void client
                  .request("/api/audio/outputs", {})
                  .then(receiveOutputs)
                  .catch((cause: unknown) =>
                    setError(
                      cause instanceof Error
                        ? cause.message
                        : "Could not refresh outputs",
                    ),
                  )
              }
            >
              <RefreshCw size={14} />
            </IconButton>
          </div>
        </Field>
      </div>
      {!state && !error && (
        <Text tone="muted" size="small">
          Loading sounds…
        </Text>
      )}
      <Input
        ref={input}
        aria-label="Upload sound file"
        type="file"
        hidden
        accept="audio/*"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          setBusy(true);
          setError("");
          void (async () => {
            if (file.size > 10 * 1024 * 1024)
              throw Error(`${file.name} exceeds 10 MB`);
            const bytes = new Uint8Array(await file.arrayBuffer());
            let binary = "";
            for (let offset = 0; offset < bytes.length; offset += 8192)
              binary += String.fromCharCode(
                ...bytes.subarray(offset, offset + 8192),
              );
            await client.request("/api/audio/upload", {
              name: file.name,
              data: btoa(binary),
            });
            setState(await client.request("/api/audio/list", {}));
          })()
            .catch((error: unknown) =>
              setError(
                error instanceof Error ? error.message : "Upload failed",
              ),
            )
            .finally(() => setBusy(false));
        }}
      />
      {state && !state.connected && (
        <Text size="small" tone="muted">
          Open stream3 desktop to play sounds and speech.
        </Text>
      )}
      {error && (
        <Text role="alert" tone="danger">
          {error}
        </Text>
      )}
      <div {...stylex.props(sharingStyles.list)}>
        {state?.assets.map((asset) => (
          <div
            key={asset.id}
            {...stylex.props(sharingStyles.entry, stylex.defaultMarker())}
          >
            <Volume2 size={14} />
            <span {...stylex.props(sharingStyles.content)}>
              {editing?.id === asset.id ? (
                <Input
                  aria-label="Sound name"
                  ref={focusInlineInput}
                  disabled={disabled || busy}
                  maxLength={200}
                  value={editing.name}
                  onChange={(event) =>
                    setEditing({ id: asset.id, name: event.target.value })
                  }
                  onKeyDown={(event) => {
                    if (event.key === "Escape") setEditing(null);
                    if (event.key === "Enter" && !busy && editing.name.trim())
                      void mutate(async () => {
                        await client.request("/api/audio/rename", editing);
                        setEditing(null);
                      });
                  }}
                />
              ) : (
                <Text
                  size="small"
                  title={asset.name}
                  xstyle={sharingStyles.name}
                >
                  {asset.name}
                </Text>
              )}
            </span>
            <Text size="small" tone="muted">
              {Math.ceil(asset.bytes / 1024)} KB
            </Text>
            <IconButton
              variant="quiet"
              label={
                preview?.assetId === asset.id
                  ? `Stop ${asset.name}`
                  : `Preview ${asset.name}`
              }
              xstyle={
                preview?.assetId === asset.id
                  ? undefined
                  : sharingStyles.rowAction
              }
              title={preview?.assetId === asset.id ? "Stop" : "Preview"}
              disabled={disabled || !state.connected}
              onClick={() => {
                if (preview?.assetId === asset.id) {
                  stopPreview();
                  return;
                }
                stopPreview();
                const current = {
                  id: crypto.randomUUID(),
                  assetId: asset.id,
                  controller: new AbortController(),
                };
                previewRef.current = current;
                setPreview(current);
                setError("");
                void client
                  .request(
                    "/api/audio/preview",
                    {
                      id: current.id,
                      assetId: current.assetId,
                      deviceId,
                      volume,
                    },
                    { signal: current.controller.signal },
                  )
                  .catch((cause: unknown) => {
                    if (previewRef.current?.id === current.id)
                      setError(
                        cause instanceof Error
                          ? cause.message
                          : "Preview failed",
                      );
                  })
                  .finally(() => {
                    if (previewRef.current?.id === current.id) {
                      previewRef.current = null;
                      setPreview(null);
                    }
                  });
              }}
            >
              {preview?.assetId === asset.id ? (
                <Square size={14} />
              ) : (
                <Play size={14} />
              )}
            </IconButton>
            {editing?.id === asset.id ? (
              <>
                <IconButton
                  variant="quiet"
                  title="Save name"
                  label="Save sound name"
                  disabled={disabled || busy || !editing.name.trim()}
                  onClick={() =>
                    void mutate(async () => {
                      await client.request("/api/audio/rename", editing);
                      setEditing(null);
                    })
                  }
                >
                  <Check size={14} />
                </IconButton>
                <IconButton
                  variant="quiet"
                  label="Cancel rename"
                  onClick={() => setEditing(null)}
                >
                  <X size={14} />
                </IconButton>
              </>
            ) : (
              <IconButton
                variant="quiet"
                xstyle={sharingStyles.rowAction}
                title="Rename"
                label={`Rename ${asset.name}`}
                disabled={disabled || busy}
                onClick={() => setEditing({ id: asset.id, name: asset.name })}
              >
                <Pencil size={14} />
              </IconButton>
            )}
            <IconButton
              variant="quiet"
              xstyle={sharingStyles.rowAction}
              title="Archive unused sound"
              label={`Archive ${asset.name}`}
              disabled={disabled || busy || preview?.assetId === asset.id}
              onClick={() =>
                void mutate(() =>
                  client.request("/api/audio/archive", { id: asset.id }),
                )
              }
            >
              <Archive size={14} />
            </IconButton>
          </div>
        ))}
      </div>
      {!!state?.archived?.length && (
        <Collapsible render={<div {...stylex.props(sharingStyles.stack)} />}>
          <CollapsibleTrigger
            render={
              <Button
                variant="quiet"
                size="small"
                xstyle={sharingStyles.action}
              />
            }
          >
            Archived sounds / {state.archived.length}
          </CollapsibleTrigger>
          <CollapsiblePanel keepMounted={false}>
            <div {...stylex.props(sharingStyles.list)}>
              <Text size="small" tone="muted">
                Archived sounds retain their files for saved actions and
                recovery, and count toward storage.
              </Text>
              {state.archived.map((asset) => (
                <div key={asset.id} {...stylex.props(sharingStyles.entry)}>
                  <Volume2 size={14} />
                  <span {...stylex.props(sharingStyles.content)}>
                    <Text title={asset.name} xstyle={sharingStyles.name}>
                      {asset.name}
                    </Text>
                  </span>
                  <IconButton
                    variant="quiet"
                    label={`Restore ${asset.name}`}
                    title="Restore"
                    disabled={disabled || busy}
                    onClick={() =>
                      void mutate(() =>
                        client.request("/api/audio/restore", { id: asset.id }),
                      )
                    }
                  >
                    <RotateCcw size={14} />
                  </IconButton>
                </div>
              ))}
            </div>
          </CollapsiblePanel>
        </Collapsible>
      )}
      {state?.assets.length === 0 && (
        <Text tone="muted">No sound assets yet.</Text>
      )}
    </SharingSection>
  );
}
