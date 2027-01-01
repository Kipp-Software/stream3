import { accessibility } from "../ui/accessibility.stylex";
import { VolumeSlider } from "./VolumeSlider";
import { Volume2, VolumeX, SlidersHorizontal, Headphones } from "lucide-react";
import { Popover, PopoverTrigger, PopoverPanel } from "../ui/Popover";
import { TabPanel, TabSelector } from "../ui/PanelTabs";
import * as stylex from "@stylexjs/stylex";
import { styles } from "./production.stylex";
import { Button } from "../ui/Button";
import { focusInlineInput, Field, Input } from "../ui/Field";
import { Fieldset } from "../ui/Fieldset";
import { Select } from "../ui/Select";
import { CheckboxField, CheckboxGroup } from "../ui/Checkbox";
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "../ui/Collapsible";
import { Toggle } from "../ui/Toggle";
import { Text } from "../ui/Text";
import {
  createContext,
  memo,
  useContext,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Stream3Client } from "@stream3/client";
import {
  liveAudioTrack,
  vodAudioTrack,
  type ApiOutput,
  type AudioOutput,
  type AudioValues,
  type SourceLibrary,
} from "@stream3/contracts";
import { NumberField } from "../ui/NumberField";
import { audioPatch, settleAudioDraft, type AudioDraft } from "./audio-drafts";
type LibrarySource = SourceLibrary["sources"][number];
export function OutputRouting({
  output,
  busy,
  outputsRunning,
  save,
}: {
  output: AudioOutput;
  busy: boolean;
  outputsRunning: boolean;
  save: (vodEnabled: boolean, expected: AudioOutput) => Promise<boolean>;
}) {
  const stopped = !outputsRunning && !output.streaming && !output.recording;
  return (
    <div {...stylex.props(styles.stack)}>
      <Text size="small" tone="muted">
        Live audio uses track {liveAudioTrack}. Assign sources to tracks in the
        mixer.
      </Text>
      <Fieldset compact disabled={busy || !stopped}>
        <CheckboxField
          label="Separate Twitch VOD audio"
          checked={output.vodEnabled}
          onCheckedChange={(enabled) => void save(enabled, output)}
        />
      </Fieldset>
      <Text size="small" tone="muted">
        {output.vodEnabled ? (
          <>
            Twitch saves track {vodAudioTrack} with the video. Include every
            source you want viewers to hear on replay.
          </>
        ) : (
          "Twitch saves the live mix with the video."
        )}
      </Text>
      {!stopped && (
        <Text as="output" paragraph tone="muted" size="small">
          Stop streaming, recording and replay to edit audio routing.
        </Text>
      )}
      <Text size="small" tone="muted">
        Recording tracks: {output.recordingTracks.join(", ") || "none"}
      </Text>
    </div>
  );
}
type Levels = ApiOutput<"/api/obs/audio-levels">;
function peakReading(peak: number) {
  const db = peak > 0 ? Math.max(-60, 20 * Math.log10(peak)) : -60;
  return {
    db,
    label: db <= -60 ? "Silent" : `${db.toFixed(1)} dBFS`,
    silent: peak <= 0,
    clipping: peak >= 1,
  };
}

// Compare the displayed reading without rounding the sample. A signal entering
// or leaving silence or full scale must still reach the meter immediately.
function sameReading(a: number, b: number) {
  if (a === b) return true;
  const left = peakReading(a);
  const right = peakReading(b);
  return (
    left.silent === right.silent &&
    left.clipping === right.clipping &&
    left.label === right.label
  );
}

export function useAudioLevels(client: Stream3Client, active: boolean) {
  const [levels, setLevels] = useState<Levels>([]);
  useEffect(() => {
    if (!active) return;
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const values = await client.request(
          "/api/obs/audio-levels",
          {},
          { signal: abort.signal },
        );
        if (!abort.signal.aborted)
          setLevels((current) =>
            current.length === values.length &&
            values.every(({ inputUuid, peak }, i) => {
              const previous = current[i];
              return (
                previous?.inputUuid === inputUuid &&
                sameReading(previous.peak, peak)
              );
            })
              ? current
              : values,
          );
      } catch {
        if (!abort.signal.aborted)
          setLevels((current) => (current.length ? [] : current));
      } finally {
        if (!abort.signal.aborted) timer = setTimeout(() => void poll(), 250);
      }
    }
    void poll();
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
  }, [client, active]);
  return active ? levels : [];
}
export function useAudioMix({
  sources,
  busy,
  disabled,
  apply,
}: {
  sources: SourceLibrary["sources"];
  busy: boolean;
  disabled: boolean;
  apply: (
    id: string,
    expected: AudioValues,
    values: AudioValues,
  ) => Promise<boolean>;
}) {
  const [drafts, setDrafts] = useState<Record<string, AudioDraft>>({});
  const pending = useRef(false);
  const [saving, setSaving] = useState<string | null>(null);
  const queued = Object.entries(drafts).some(
    ([id, draft]) =>
      draft.status === "pending" && sources.some((s) => s.inputUuid === id),
  );
  const saveNext = useEffectEvent(async () => {
    if (pending.current || busy || disabled) return;
    const next = Object.entries(drafts).find(
      ([id, draft]) =>
        draft.status === "pending" && sources.some((s) => s.inputUuid === id),
    );
    if (!next) return;
    const [id, sent] = next;
    pending.current = true;
    setSaving(id);
    try {
      const ok = await apply(id, sent.before, sent.value);
      setDrafts((current) => {
        const draft = current[id];
        if (!draft) return current;
        const remaining = ok
          ? settleAudioDraft(draft, sent)
          : { ...draft, status: "failed" as const };
        const result = { ...current };
        delete result[id];
        if (remaining) result[id] = remaining;
        return result;
      });
    } finally {
      pending.current = false;
      setSaving(null);
    }
  });
  useEffect(() => {
    if (!queued || busy || disabled || saving) return;
    const timer = setTimeout(() => void saveNext(), 75);
    return () => clearTimeout(timer);
  }, [queued, busy, disabled, saving]);
  const sourceIds = new Set(sources.map((source) => source.inputUuid));
  if (Object.keys(drafts).some((id) => !sourceIds.has(id))) {
    setDrafts(
      Object.fromEntries(
        Object.entries(drafts).filter(([id]) => sourceIds.has(id)),
      ),
    );
  }

  return {
    channel: (source: LibrarySource) => ({
      draft: drafts[source.inputUuid] ?? null,
      saving: saving === source.inputUuid,
      change: (patch: Partial<AudioValues>) =>
        setDrafts((current) => {
          const previous = current[source.inputUuid];
          const before = previous?.before ?? source.audio!;
          const value = { ...(previous?.value ?? source.audio!), ...patch };
          const next = { ...current };
          if (
            saving !== source.inputUuid &&
            !Object.keys(audioPatch(before, value)).length
          )
            delete next[source.inputUuid];
          else
            next[source.inputUuid] = {
              before,
              value,
              status: previous?.status ?? "pending",
            };
          return next;
        }),
      retry: () =>
        setDrafts((current) => {
          const draft = current[source.inputUuid];
          return draft
            ? {
                ...current,
                [source.inputUuid]: { ...draft, status: "pending" },
              }
            : current;
        }),
      discard: () =>
        setDrafts((current) => {
          const next = { ...current };
          delete next[source.inputUuid];
          return next;
        }),
    }),
  };
}
// Meter updates shouldn't rerender all the faders, popovers and routing controls.
const MeterLevels = createContext<Levels>([]);
function MeterGroup({
  client,
  active,
  children,
}: {
  client: Stream3Client;
  active: boolean;
  children: ReactNode;
}) {
  const levels = useAudioLevels(client, active);
  return (
    <MeterLevels value={levels}>
      <div {...stylex.props(styles.mixer)}>{children}</div>
    </MeterLevels>
  );
}

function ChannelMeter({
  source,
  compact,
}: {
  source: LibrarySource;
  compact?: boolean;
}) {
  const levels = useContext(MeterLevels);
  const peak = levels.find((l) => l.inputUuid === source.inputUuid)?.peak ?? 0;
  return <PeakMeter name={source.inputName} peak={peak} compact={compact} />;
}

export function AudioMixer({
  client,
  active,
  sources,
  output,
  disabled,
  mix,
  compact = false,
}: {
  client: Stream3Client;
  active: boolean;
  sources: SourceLibrary["sources"];
  compact?: boolean;
  output: AudioOutput | null;
  disabled: boolean;
  mix: ReturnType<typeof useAudioMix>;
}) {
  const audio = sources.filter((s) => s.audio);
  return (
    <MeterGroup client={client} active={active && audio.length > 0}>
      {audio.map((source) => (
        <AudioChannel
          key={source.inputUuid}
          compact={compact}
          source={source}
          audio={source.audio!}
          output={output}
          disabled={disabled}
          {...mix.channel(source)}
        />
      ))}
      {!audio.length && (
        <Text as="p">No audio sources. Create an audio input in Sources.</Text>
      )}
    </MeterGroup>
  );
}
function AudioChannel({
  compact,
  source,
  audio,
  output,
  disabled,
  draft,
  saving,
  change,
  retry,
  discard,
}: {
  compact: boolean;
  source: LibrarySource;
  audio: AudioValues;
  output: AudioOutput | null;
  disabled: boolean;
  draft: AudioDraft | null;
  saving: boolean;
  change: (patch: Partial<AudioValues>) => void;
  retry: () => void;
  discard: () => void;
}) {
  const [settingsTab, setSettingsTab] = useState<"monitor" | "timing">(
    "monitor",
  );
  const channelTrigger = useRef<HTMLButtonElement>(null);
  const value = draft?.value ?? audio;
  return (
    <div
      {...stylex.props(styles.strip, compact && styles.levelStrip)}
      aria-busy={saving}
    >
      {compact ? (
        <Collapsible render={<div {...stylex.props(styles.levelRow)} />}>
          <CollapsibleTrigger
            ref={channelTrigger}
            render={
              <Button
                size="icon"
                variant="quiet"
                aria-label={`Volume for ${source.inputName}`}
                xstyle={styles.levelIcon}
                title={`Volume for ${source.inputName}`}
              />
            }
          >
            {value.muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
          </CollapsibleTrigger>
          <div {...stylex.props(styles.volumeReveal)}>
            <span title={source.inputName} {...stylex.props(styles.volumeName)}>
              {source.inputName}
            </span>
            <CollapsiblePanel xstyle={styles.volumeControl}>
              <VolumeSlider
                name={source.inputName}
                value={value.volumeDb}
                disabled={disabled}
                onChange={(volumeDb) => change({ volumeDb })}
              />
            </CollapsiblePanel>
          </div>
          <ChannelMeter source={source} compact />
          <InlineVolumeValue
            name={source.inputName}
            value={value.volumeDb}
            muted={value.muted}
            disabled={disabled}
            change={(volumeDb) => change({ volumeDb })}
          />
        </Collapsible>
      ) : (
        <>
          <div {...stylex.props(styles.channelHeader)}>
            <div {...stylex.props(styles.channelIdentity)}>
              <span title={source.inputName} {...stylex.props(styles.title)}>
                {source.inputName}
              </span>
              <Popover>
                <PopoverTrigger
                  ref={channelTrigger}
                  openOnHover
                  delay={200}
                  closeDelay={250}
                  render={
                    <Button
                      variant="quiet"
                      size="small"
                      xstyle={styles.trackTrigger}
                    />
                  }
                  aria-label={`Audio tracks for ${source.inputName}: ${value.tracks.join(", ") || "none"} enabled`}
                >
                  {[1, 2, 3, 4, 5, 6].map((track) => (
                    <span
                      key={track}
                      aria-hidden="true"
                      {...stylex.props(
                        styles.trackIndicator,
                        value.tracks.includes(track) && styles.trackEnabled,
                      )}
                    >
                      {track}
                    </span>
                  ))}
                </PopoverTrigger>
                <PopoverPanel
                  title="Audio tracks"
                  width={280}
                  showHeader={false}
                >
                  <div {...stylex.props(styles.popoverBody)}>
                    <Fieldset compact disabled={disabled}>
                      <CheckboxGroup
                        label={`Tracks for ${source.inputName}`}
                        value={value.tracks.map(String)}
                        onValueChange={(tracks) =>
                          change({
                            tracks: tracks.map(Number).sort((a, b) => a - b),
                          })
                        }
                      >
                        {[1, 2, 3, 4, 5, 6].map((track) => (
                          <CheckboxField
                            key={track}
                            label={
                              <span {...stylex.props(styles.trackLabel)}>
                                <span>Track {track}</span>
                                {output && liveAudioTrack === track && (
                                  <span {...stylex.props(styles.trackRole)}>
                                    Live
                                  </span>
                                )}
                                {output?.vodEnabled &&
                                  vodAudioTrack === track && (
                                    <span {...stylex.props(styles.trackRole)}>
                                      VOD
                                    </span>
                                  )}
                                {output?.recordingTracks.includes(track) && (
                                  <span {...stylex.props(styles.trackRole)}>
                                    Recording
                                  </span>
                                )}
                              </span>
                            }
                            value={String(track)}
                          />
                        ))}
                      </CheckboxGroup>
                    </Fieldset>
                  </div>
                </PopoverPanel>
              </Popover>
            </div>
            {value.monitor !== "OBS_MONITORING_TYPE_NONE" && (
              <span title="Audio monitoring enabled">
                <Headphones size={14} />
              </span>
            )}
            <Toggle
              size="icon"
              variant={value.muted ? "default" : "quiet"}
              disabled={disabled}
              pressed={value.muted}
              highlight={false}
              aria-label={`Mute ${source.inputName}`}
              title={`${value.muted ? "Unmute" : "Mute"} ${source.inputName} (applies live)`}
              onPressedChange={(muted) => change({ muted })}
            >
              {value.muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
            </Toggle>
            <Popover>
              <PopoverTrigger
                render={<Button size="icon" variant="quiet" />}
                aria-label={`Audio settings for ${source.inputName}`}
                title="Monitoring and timing"
              >
                <SlidersHorizontal size={15} />
              </PopoverTrigger>
              <PopoverPanel title={source.inputName} width={350}>
                <TabSelector
                  label="Channel settings"
                  xstyle={styles.popoverBody}
                  value={settingsTab}
                  onValueChange={setSettingsTab}
                  options={[
                    { value: "monitor", label: "Monitor" },
                    { value: "timing", label: "Timing" },
                  ]}
                >
                  <Fieldset compact disabled={disabled}>
                    <TabPanel value="monitor">
                      <Field layout="row" label="Monitor">
                        <Select
                          value={value.monitor}
                          options={[
                            { value: "OBS_MONITORING_TYPE_NONE", label: "Off" },
                            {
                              value: "OBS_MONITORING_TYPE_MONITOR_ONLY",
                              label: "Monitor only (mute output)",
                            },
                            {
                              value: "OBS_MONITORING_TYPE_MONITOR_AND_OUTPUT",
                              label: "Monitor and output",
                            },
                          ]}
                          onValueChange={(monitor) => {
                            if (
                              monitor === "OBS_MONITORING_TYPE_NONE" ||
                              monitor === "OBS_MONITORING_TYPE_MONITOR_ONLY" ||
                              monitor ===
                                "OBS_MONITORING_TYPE_MONITOR_AND_OUTPUT"
                            )
                              change({ monitor });
                          }}
                        />
                      </Field>

                      <Text as="p" size="small" tone="muted">
                        Use headphones. Choose the monitoring device in
                        Broadcast setup.
                      </Text>
                    </TabPanel>
                    <TabPanel value="timing">
                      <NumberField
                        label="Balance (0 left, 1 right)"
                        unit=""
                        min={0}
                        max={1}
                        step={0.05}
                        value={value.balance}
                        change={(balance) => change({ balance })}
                      />
                      <NumberField
                        label="Sync offset (ms)"
                        unit=""
                        min={-950}
                        max={20000}
                        step={1}
                        value={value.syncOffset}
                        change={(syncOffset) => change({ syncOffset })}
                      />
                    </TabPanel>
                  </Fieldset>
                </TabSelector>
              </PopoverPanel>
            </Popover>
          </div>
          <div {...stylex.props(styles.fader)}>
            <ChannelMeter source={source} />
            <VolumeSlider
              name={source.inputName}
              value={value.volumeDb}
              disabled={disabled}
              onChange={(volumeDb) => change({ volumeDb })}
            />
            <NumberField
              label=""
              name={`${source.inputName} level`}
              unit="dB"
              min={-100}
              max={26}
              step={0.1}
              value={value.volumeDb}
              disabled={disabled}
              change={(volumeDb) => change({ volumeDb })}
            />
          </div>
        </>
      )}
      {(draft?.status === "failed" || (draft && disabled)) && (
        <div {...stylex.props(styles.applied)}>
          <Text as="output" size="small" tone="muted">
            {draft?.status === "failed"
              ? "Changes not saved. Retry or discard to use the current mix."
              : disabled
                ? "Waiting for the mixer…"
                : "Saving changes…"}
          </Text>
          {draft?.status === "failed" && (
            <div {...stylex.props(styles.row)}>
              <Button
                size="small"
                disabled={disabled || saving}
                onClick={retry}
              >
                Retry changes
              </Button>
              <Button
                size="small"
                variant="quiet"
                disabled={saving}
                onClick={() => {
                  discard();
                  channelTrigger.current?.focus();
                }}
              >
                Discard
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function InlineVolumeValue({
  name,
  value,
  muted,
  disabled,
  change,
}: {
  name: string;
  value: number;
  muted: boolean;
  disabled: boolean;
  change: (value: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const previousVolume = useRef(value);
  const trigger = useRef<HTMLButtonElement>(null);
  const parsed = draft === null || !draft.trim() ? NaN : Number(draft);
  const valid = Number.isFinite(parsed) && parsed >= -100 && parsed <= 26;
  const close = () => {
    setDraft(null);
    requestAnimationFrame(() => trigger.current?.focus());
  };
  return (
    <div {...stylex.props(styles.levelValueSlot)}>
      {draft === null ? (
        <Button
          ref={trigger}
          variant="quiet"
          size="small"
          xstyle={styles.levelValue}
          disabled={disabled}
          aria-label={`Set ${name} volume`}
          title="Set exact volume"
          onClick={() => {
            previousVolume.current = value;
            setDraft(value.toFixed(1));
          }}
        >
          {muted ? "Muted" : value.toFixed(1)}
        </Button>
      ) : (
        <Input
          size="small"
          ref={focusInlineInput}
          inputMode="decimal"
          aria-label={`${name} volume in dB`}
          aria-invalid={!valid}
          title={valid ? "Volume in dB" : "Enter a volume from -100 to +26 dB"}
          xstyle={styles.levelValueInput}
          value={draft}
          disabled={disabled}
          onFocus={(event) => event.target.select()}
          onChange={(event) => {
            const text = event.target.value;
            setDraft(text);
            const next = text.trim() ? Number(text) : NaN;
            if (Number.isFinite(next) && next >= -100 && next <= 26)
              change(next);
          }}
          onBlur={() => {
            if (valid) setDraft(null);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              change(previousVolume.current);
              close();
            } else if (event.key === "Enter" && valid) {
              event.preventDefault();
              change(parsed);
              close();
            }
          }}
        />
      )}
      <span
        aria-hidden="true"
        {...stylex.props(styles.levelValueUnit)}
        hidden={muted && draft === null}
      >
        dB
      </span>
    </div>
  );
}

export function PeakMeter({
  name,
  peak,
  compact = false,
}: {
  name: string;
  peak: number;
  compact?: boolean;
}) {
  const { db, label: level } = peakReading(peak);
  return (
    <div
      {...stylex.props(styles.meter, !compact && styles.channelMeter)}
      title={compact ? "Peak level (dBFS)" : level}
    >
      <meter
        {...stylex.props(accessibility.visuallyHidden)}
        aria-label={`${name} peak level`}
        min={-60}
        max={0}
        value={db}
        aria-valuetext={level}
      />
      <div aria-hidden="true" {...stylex.props(styles.meterBackground)} />
      <div
        {...stylex.props(
          styles.meterFill(Math.min(100, ((db + 60) / 60) * 100)),
        )}
      />
      <MeterScale />
    </div>
  );
}

const MeterScale = memo(function MeterScale() {
  return (
    <div aria-hidden="true" {...stylex.props(styles.meterScale)}>
      {[-60, -40, -20, -10, 0].map((level) => {
        const percent = ((level + 60) / 60) * 100;
        return (
          <span key={level}>
            <span {...stylex.props(styles.meterTick(percent))} />
            <span {...stylex.props(styles.meterTickLabel(percent))}>
              {level}
            </span>
          </span>
        );
      })}
    </div>
  );
});
