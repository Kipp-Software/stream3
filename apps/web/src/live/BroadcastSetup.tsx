import * as stylex from "@stylexjs/stylex";
import { useEffect, useState } from "react";
import { FolderOpen, RefreshCw } from "lucide-react";
import {
  outputBitrateLimits,
  replaySecondsLimits,
  portraitSetupProblem,
  type ApiRequest,
  type BroadcastSetup as Setup,
  type MultistreamConfig,
  type OutputSettings,
  type OutputSettingsInput,
} from "@stream3/contracts";
import { ActionGroup } from "../ui/ActionGroup";
import { Button } from "../ui/Button";
import { CheckboxField } from "../ui/Checkbox";
import {
  Dialog,
  ConfirmDialog,
  DialogFooter,
  dialogLayout,
} from "../ui/Dialog";
import { Field, Input } from "../ui/Field";
import { Fieldset } from "../ui/Fieldset";
import { NumberField } from "../ui/NumberField";
import { Select } from "../ui/Select";
import { Text } from "../ui/Text";
import { space, type } from "../ui/tokens.stylex";

export function PortraitGuide({ twitch = false }: { twitch?: boolean }) {
  return (
    <div {...stylex.props(styles.stack)}>
      <Text as="p" size="small">
        Choose <b>Edit portrait crop</b> in Program to frame the portrait
        canvas. It shares the landscape video's frame rate and audio.
      </Text>
      {twitch && (
        <Text as="p" size="small">
          Turn on <b>Enhanced Broadcasting</b> in Broadcast setup. Twitch
          manages quality tracks and switches views on supported devices.{" "}
          <a
            href="https://help.twitch.tv/s/article/dual-format-vertical-video"
            target="_blank"
            rel="noopener noreferrer"
          >
            Check eligibility ↗
          </a>
        </Text>
      )}
      <Text as="p" tone="muted" size="small">
        Allow extra encoder capacity and upload bandwidth for paired views.
      </Text>
    </div>
  );
}

function editable({
  monitoringDevices: _,
  ...fields
}: OutputSettings): OutputSettingsInput {
  return fields;
}

export function BroadcastSetup({
  request,
  config,
  locked,
  browse,
  connected,
  onClose,
}: {
  request: ApiRequest;
  config: MultistreamConfig;
  locked: boolean;
  browse?: () => Promise<string | null>;
  connected: boolean;
  onClose: () => void;
}) {
  const [setup, setSetup] = useState<Setup | null>(null);
  const [saved, setSaved] = useState<OutputSettings | null>(null);
  const [draft, setDraft] = useState<OutputSettingsInput | null>(null);
  const [operation, setOperation] = useState<"save" | "browse" | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [latest, setLatest] = useState<{
    request: ApiRequest;
    refresh: number;
    error: string;
  } | null>(null);
  if (!connected && latest) setLatest(null);
  const checking =
    connected && (latest?.request !== request || latest.refresh !== refresh);
  const readError = checking ? "" : latest?.error;
  useEffect(() => {
    if (!connected) return;
    const controller = new AbortController();
    const options = { signal: controller.signal };
    // Keep the encoder health report available if device enumeration fails.
    void Promise.allSettled([
      request("/api/multistream/output", {}, options),
      request("/api/multistream/setup", {}, options),
    ]).then(([settings, report]) => {
      if (controller.signal.aborted) return;
      if (settings.status === "fulfilled") setSaved(settings.value);
      setSetup(report.status === "fulfilled" ? report.value : null);
      const failure =
        settings.status === "rejected"
          ? settings
          : report.status === "rejected"
            ? report
            : null;
      setLatest({
        request,
        refresh,
        error: !failure
          ? ""
          : failure.reason instanceof Error
            ? failure.reason.message
            : "Could not check output settings. Try again.",
      });
    });
    return () => controller.abort();
  }, [request, refresh, connected]);

  const value = draft ?? (saved && editable(saved));
  const busy = operation !== null;
  const blocked =
    busy ||
    checking ||
    locked ||
    !connected ||
    !setup?.available ||
    !!readError;
  const stale = !!(draft && saved && draft.revision !== saved.revision);
  const change = (update: Partial<OutputSettingsInput>) => {
    if (!value || !saved || blocked || stale) return;
    const next = { ...value, ...update };
    setError("");
    setDraft(
      Object.entries(next).every(
        ([key, field]) => saved[key as keyof OutputSettingsInput] === field,
      )
        ? null
        : next,
    );
  };
  const chooseFolder = async () => {
    if (!browse || blocked || stale) return;
    setOperation("browse");
    setError("");
    try {
      const folder = await browse();
      if (folder) change({ recordingPath: folder });
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not choose a folder. Enter its full path.",
      );
    } finally {
      setOperation(null);
    }
  };
  const save = async () => {
    if (!draft || blocked || stale || !draft.recordingPath.trim()) return;
    setOperation("save");
    setError("");
    try {
      await request("/api/multistream/configure-output", draft);
      onClose();
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not save output settings. Check again.",
      );
    } finally {
      setOperation(null);
    }
  };
  const close = () => (draft ? setConfirm(true) : onClose());
  const devices = saved?.monitoringDevices ?? [];
  const deviceMissing =
    !!value &&
    !devices.some((device) => device.id === value.monitoringDeviceId);
  const portrait = config.destinations.filter(
    (d) => d.enabled && (d.feed === "portrait" || d.feed === "dual"),
  );
  const twitch = portrait.some(
    (d) => d.provider === "twitch" && d.feed === "dual",
  );
  const problem =
    setup && portrait.length ? portraitSetupProblem(setup, twitch) : null;
  return (
    <Dialog
      title="Broadcast setup"
      onClose={close}
      busy={busy}
      xstyle={[dialogLayout.column, dialogLayout.wide]}
    >
      <div {...stylex.props(dialogLayout.scroll)}>
        <div {...stylex.props(styles.heading)}>
          <h3 {...stylex.props(styles.title)}>Output settings</h3>
          <Button
            variant="quiet"
            size="small"
            disabled={busy || !connected || checking}
            onClick={() => {
              setError("");
              setRefresh((n) => n + 1);
            }}
          >
            <RefreshCw size={13} /> {checking ? "Checking…" : "Check again"}
          </Button>
        </div>
        {!connected ? (
          <Text as="output" tone="warning">
            Waiting for the production engine. Check Capture &amp; devices.
          </Text>
        ) : readError ? (
          <Text as="p" tone="danger" role="alert">
            {readError}
          </Text>
        ) : !checking && setup && !setup.available ? (
          <Text as="p" tone="warning">
            {setup.message ||
              "The production engine is unavailable. Check again."}
          </Text>
        ) : locked ? (
          <Text as="p" tone="muted">
            End the broadcast and stop recording and replay before changing
            output settings.
          </Text>
        ) : null}
        {value && (
          <Fieldset disabled={blocked || stale} xstyle={styles.fields}>
            <div {...stylex.props(styles.grid)}>
              <Field label="Resolution">
                <Select
                  value={value.size}
                  options={[
                    { value: "720p", label: "1280 × 720" },
                    { value: "1080p", label: "1920 × 1080" },
                  ]}
                  onValueChange={(size) =>
                    change({ size: size === "1080p" ? "1080p" : "720p" })
                  }
                />
              </Field>
              <Field label="Frame rate">
                <Select
                  value={value.fps}
                  options={[
                    { value: 30, label: "30 fps" },
                    { value: 60, label: "60 fps" },
                  ]}
                  onValueChange={(fps) =>
                    change({ fps: fps === "30" ? 30 : 60 })
                  }
                />
              </Field>
              <NumberField
                label="Video bitrate"
                unit="kbps"
                layout="stacked"
                value={value.bitrate}
                {...outputBitrateLimits}
                step={100}
                change={(bitrate) => change({ bitrate })}
              />
            </div>
            <div {...stylex.props(styles.stack)}>
              <CheckboxField
                label="Enhanced Broadcasting for Twitch"
                checked={value.enhanced}
                onCheckedChange={(enhanced) => change({ enhanced })}
              />
              <Text as="p" tone="muted" size="small">
                Twitch chooses quality tracks for enhanced streams. Independent
                feeds use your video bitrate.
              </Text>
            </div>
            <div {...stylex.props(styles.stack)}>
              <h3 {...stylex.props(styles.title)}>Recording and replay</h3>
              <div {...stylex.props(styles.path)}>
                <Field label="Recording folder">
                  <Input
                    value={value.recordingPath}
                    required
                    maxLength={4096}
                    onChange={(event) =>
                      change({ recordingPath: event.target.value })
                    }
                  />
                </Field>
                {browse && (
                  <Button
                    onClick={() => void chooseFolder()}
                    loading={operation === "browse"}
                  >
                    <FolderOpen size={14} />
                    Browse
                  </Button>
                )}
              </div>
              <Text
                as="p"
                size="small"
                tone={value.recordingPath.trim() ? "muted" : "danger"}
              >
                Use the full path of an existing folder on the computer running
                stream3.
              </Text>
            </div>
            <div {...stylex.props(styles.grid)}>
              <Field label="File format">
                <Select
                  value={value.recordingFormat}
                  options={[
                    { value: "hybrid_mp4", label: "Hybrid MP4" },
                    { value: "mkv", label: "MKV" },
                  ]}
                  onValueChange={(format) =>
                    change({
                      recordingFormat: format === "mkv" ? "mkv" : "hybrid_mp4",
                    })
                  }
                />
              </Field>
              <NumberField
                label="Replay buffer"
                unit="sec"
                layout="stacked"
                value={value.replaySeconds}
                {...replaySecondsLimits}
                step={1}
                change={(replaySeconds) => change({ replaySeconds })}
              />
            </div>
            <Field label="Audio monitoring device">
              <Select
                value={value.monitoringDeviceId}
                disabled={!devices.length}
                filterLabel={devices.length > 8 ? "Find device" : undefined}
                options={[
                  ...(deviceMissing
                    ? [
                        {
                          value: value.monitoringDeviceId,
                          label: devices.length
                            ? "Device unavailable"
                            : "System default",
                          disabled: true,
                        },
                      ]
                    : []),
                  ...devices.map((device) => ({
                    value: device.id,
                    label: device.name,
                  })),
                ]}
                onValueChange={(monitoringDeviceId) =>
                  change({ monitoringDeviceId })
                }
              />
            </Field>
          </Fieldset>
        )}
        {connected && setup?.available && !checking && (
          <div {...stylex.props(styles.stack)}>
            <h3 {...stylex.props(styles.title)}>Current output</h3>
            <Text as="p" size="small">
              {[
                setup.size,
                setup.fps && setup.fps + " fps",
                setup.bitrate && setup.bitrate + " kbps",
                setup.audio.channels === 2
                  ? "Stereo"
                  : setup.audio.channels + " channels",
                setup.audio.sampleRate / 1000 + " kHz",
              ]
                .filter(Boolean)
                .join(" · ")}
            </Text>
            {setup.outputs.map((output) => (
              <Text key={output.feed} as="p" size="small">
                {output.feed === "program" ? "Landscape" : "Portrait"} ·{" "}
                {output.width} × {output.height} · {output.fps} fps ·{" "}
                {output.encoder} encoder
              </Text>
            ))}
            {problem ? (
              <Text as="p" size="small" tone="warning">
                {problem}
              </Text>
            ) : (
              <Text as="p" size="small" tone="muted">
                Choose a format for each destination. Use Edit portrait crop in
                Program to frame all portrait views.
              </Text>
            )}
          </div>
        )}
      </div>
      <DialogFooter xstyle={styles.stack}>
        {error && (
          <Text role="alert" tone="danger">
            {error}
          </Text>
        )}
        {stale && (
          <ActionGroup>
            <Text role="alert" tone="warning">
              Output settings changed while you were editing.
            </Text>
            <Button
              size="small"
              disabled={busy || checking}
              onClick={() => {
                setDraft(null);
                setError("");
              }}
            >
              Discard edits and reload
            </Button>
          </ActionGroup>
        )}
        <ActionGroup align="end">
          <Button disabled={busy} onClick={close}>
            {draft ? "Cancel" : "Done"}
          </Button>
          <Button
            variant="primary"
            loading={operation === "save"}
            disabled={blocked || stale || !draft?.recordingPath.trim()}
            onClick={() => void save()}
          >
            Save settings
          </Button>
        </ActionGroup>
      </DialogFooter>
      {confirm && (
        <ConfirmDialog
          title="Discard output changes?"
          description="The current output settings will stay in effect."
          confirmLabel="Discard changes"
          onClose={() => setConfirm(false)}
          onConfirm={onClose}
        />
      )}
    </Dialog>
  );
}

const styles = stylex.create({
  title: { fontSize: type.body, fontWeight: 600 },
  heading: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.sm,
  },
  fields: {
    display: "flex",
    flexDirection: "column",
    gap: space.lg,
    borderWidth: 0,
    paddingBlock: 0,
    paddingInline: 0,
    minWidth: 0,
  },
  stack: {
    display: "flex",
    flexDirection: "column",
    gap: space.sm,
    minWidth: 0,
  },
  grid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
    gap: space.md,
  },
  path: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr) auto",
    alignItems: "end",
    gap: space.md,
  },
});
