import { Piano, Trash2, Plug, Radio } from "lucide-react";
import { sharingStyles } from "../sharing/sharing.styles";
import { automationForm } from "../form.styles";
import {
  useEffectEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import * as stylex from "@stylexjs/stylex";
import type { Stream3Client } from "@stream3/client";
import {
  canRunManuallyWithoutArguments,
  learnedMidiPress,
  type AutomationSaved,
  type MidiConfiguration,
  type MidiBinding,
} from "@stream3/contracts";
import { createMidiLearning, type MidiLearningState } from "./midi-learning";
import { createMidiSnapshots, type MidiSnapshot } from "./midi-snapshot";
import { SharingSection } from "../sharing/SharingWorkspace";
import { Button, IconButton } from "../../ui/Button";
import { ActionGroup } from "../../ui/ActionGroup";
import { Select } from "../../ui/Select";
import { CheckboxField } from "../../ui/Checkbox";
import { NumberField } from "../../ui/NumberField";
import { Field } from "../../ui/Field";
import { Fieldset } from "../../ui/Fieldset";
import { Text } from "../../ui/Text";
import { space } from "../../ui/tokens.stylex";

const emptyMapping: MidiBinding = {
  automationId: "",
  port: "",
  channel: 1,
  kind: "note",
  number: 60,
  mode: "press",
  minimum: 0,
  maximum: 127,
};

function sameMapping(a: MidiBinding, b: MidiBinding) {
  return (
    a.automationId === b.automationId &&
    a.port === b.port &&
    a.channel === b.channel &&
    a.number === b.number &&
    a.kind === b.kind &&
    (a.anyChannel ?? false) === (b.anyChannel ?? false) &&
    (a.anyNumber ?? false) === (b.anyNumber ?? false) &&
    (a.mode ?? "press") === (b.mode ?? "press") &&
    (a.minimum ?? 0) === (b.minimum ?? 0) &&
    (a.maximum ?? 127) === (b.maximum ?? 127)
  );
}

type MidiChange = {
  kind: "mapping" | "settings";
  next: MidiConfiguration;
  expectedRevision: number;
};

export function AutomationMidi({
  client,
  active,
  definitions,
  disabled,
  embedded = false,
}: {
  client: Stream3Client;
  active: boolean;
  definitions: AutomationSaved[];
  disabled: boolean;
  embedded?: boolean;
}) {
  const [now, setNow] = useState(() => performance.now());
  const [snapshot, setSnapshot] = useState<MidiSnapshot | null>(null);
  const snapshots = useMemo(
    () =>
      createMidiSnapshots(
        (signal) => client.request("/api/controls/midi", {}, { signal }),
        setSnapshot,
      ),
    [client],
  );
  const [mapping, setMapping] = useState(emptyMapping);
  const action = mapping.automationId;
  // An index identifies a mapping only within the revision opened for editing.
  const [editing, setEditing] = useState<{
    index: number;
    revision: number;
    previousDraft: MidiBinding;
  } | null>(null);
  const actionField = useRef<HTMLButtonElement>(null);
  const connection = useRef<HTMLButtonElement>(null);
  const retry = useRef<HTMLButtonElement>(null);
  const discard = useRef<HTMLButtonElement>(null);
  const focusAfter = useRef<"mapping" | "settings" | "failure" | null>(null);
  const resetMapping = () => {
    focusAfter.current = "mapping";
    setMapping(editing?.previousDraft ?? emptyMapping);
    setEditing(null);
  };
  const [learning, setLearning] = useState<MidiLearningState>({
    status: "idle",
  });
  const [failed, setFailed] = useState<MidiChange | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const learned = useRef<string | null>(null);
  const learner = useMemo(
    () =>
      createMidiLearning(
        {
          reserve: () => client.request("/api/controls/midi/learn/session", {}),
          change: (input) => client.request("/api/controls/midi/learn", input),
        },
        setLearning,
        (cause) =>
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not update MIDI learning",
          ),
      ),
    [client],
  );
  useEffect(() => {
    if (!active || disabled) learner.stop();
    return () => learner.stop();
  }, [learner, active, disabled]);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    let pending = false;
    const refresh = async () => {
      if (pending) return;
      pending = true;
      try {
        await snapshots.refresh(controller.signal);
      } catch (cause) {
        if (!controller.signal.aborted)
          setError(
            cause instanceof Error ? cause.message : "MIDI status unavailable",
          );
      } finally {
        pending = false;
      }
    };
    void refresh();
    const timer = setInterval(() => {
      setNow(performance.now());
      void refresh();
    }, 1000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [snapshots, active]);
  // Live validates the entire set. Keep a rejected set together so further
  // repairs build on the previous ones, even as status polling continues.
  const configuration = failed?.next ?? snapshot;
  const bindings = configuration?.bindings ?? [];
  const actions = new Map(
    definitions
      .filter(({ definition }) => canRunManuallyWithoutArguments(definition))
      .map(({ definition }) => [definition.id, definition.name]),
  );
  const available = actions.has(action);
  const repairing = failed?.kind === "settings";
  const expectedRevision =
    failed?.expectedRevision ?? editing?.revision ?? snapshot?.revision;
  const stale = expectedRevision !== snapshot?.revision;
  const locked =
    disabled ||
    saving ||
    stale ||
    failed?.kind === "mapping" ||
    learning.status !== "idle";
  const settingsLocked = locked || !!editing || !snapshot;
  useLayoutEffect(() => {
    if (!focusAfter.current || saving) return;
    const target = focusAfter.current;
    focusAfter.current = null;
    // A slow response must not pull focus back after navigation.
    if (!active || !document.activeElement?.matches("body, :disabled")) return;
    if (target === "failure") {
      (retry.current?.disabled ? discard : retry).current?.focus();
    } else {
      (target === "mapping" ? actionField : connection).current?.focus();
    }
  }, [active, editing, failed, saving, snapshot?.revision]);
  const save = async (
    next: MidiConfiguration,
    kind: MidiChange["kind"] = "settings",
  ) => {
    if (expectedRevision === undefined || stale || saving || disabled) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await client.request("/api/controls/midi/save", {
        ...next,
        expectedRevision,
      });
      snapshots.saved(next, expectedRevision + 1);
      setFailed(null);
      if (kind === "mapping") resetMapping();
      else if (snapshot && next.bindings.length < snapshot.bindings.length)
        focusAfter.current = "mapping";
      else if (failed) focusAfter.current = "settings";
      setNotice("MIDI settings saved to live");
    } catch (cause) {
      focusAfter.current = "failure";
      setFailed({ next, expectedRevision, kind });
      setError(
        cause instanceof Error ? cause.message : "Could not save MIDI settings",
      );
      return;
    } finally {
      setSaving(false);
    }
    try {
      await snapshots.refresh();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "MIDI status unavailable",
      );
    }
  };
  const saveLearned = useEffectEvent((next: MidiConfiguration) => save(next));
  useEffect(() => {
    if (!active || disabled || learning.status !== "learning" || !snapshot)
      return;
    const last = learnedMidiPress(
      snapshot.learning,
      snapshot.status,
      learning.sessionId,
      performance.now(),
    );
    if (!last || last.id === learned.current) return;
    learned.current = last.id;
    learner.stop();
    const next = {
      enabled: snapshot.enabled,
      bindings: [
        ...snapshot.bindings,
        {
          port: last.port,
          channel: last.channel,
          kind: last.kind,
          number: last.number,
          ...(last.kind === "program" ? { mode: "change" as const } : {}),
          automationId: learning.action,
        },
      ],
    };
    void saveLearned(next);
  }, [snapshot, learning, learner, active, disabled]);
  const learningDeadline =
    learning.status === "learning"
      ? snapshot?.learning?.sessionId === learning.sessionId
        ? snapshot.learning.deadline
        : learning.deadline
      : undefined;
  return (
    <SharingSection
      embedded={embedded}
      title={
        <span {...stylex.props(sharingStyles.heading)}>
          <Piano size={15} />
          MIDI controls
        </span>
      }
      open={false}
    >
      <div {...stylex.props(styles.stack)}>
        {(error || snapshot?.status.error) && (
          <Text tone="danger" role="alert">
            {error || snapshot?.status.error}
          </Text>
        )}
        {failed && (
          <>
            {!stale && (
              <Text tone="warning" size="small">
                Changes are unsaved. Saving or removing a mapping submits all
                pending changes.
                {failed.next.enabled !== snapshot?.enabled &&
                  (failed.next.enabled
                    ? " This will connect MIDI."
                    : " This will disconnect MIDI.")}
              </Text>
            )}
            <ActionGroup compact>
              <Button
                ref={retry}
                size="small"
                loading={saving}
                disabled={disabled || stale || (repairing && !!editing)}
                onClick={() => void save(failed.next, failed.kind)}
              >
                Retry save
              </Button>
              <Button
                ref={discard}
                size="small"
                disabled={saving}
                onClick={() => {
                  setFailed(null);
                  if (failed.kind === "mapping" || editing) resetMapping();
                  else focusAfter.current = "settings";
                  setError("");
                }}
              >
                Discard changes
              </Button>
            </ActionGroup>
          </>
        )}
        {notice && <Text as="output">{notice}</Text>}
        {!snapshot && !error && (
          <Text tone="muted">Loading MIDI settings…</Text>
        )}
        <Text size="small" tone="muted">
          Map notes and control changes to actions. Connected inputs reopen
          automatically; up to 256 mappings.
        </Text>
        <div {...stylex.props(sharingStyles.toolbar)}>
          <Button
            xstyle={sharingStyles.action}
            size="small"
            ref={connection}
            disabled={settingsLocked || !!failed}
            onClick={() => {
              void save({ enabled: !snapshot?.enabled, bindings });
            }}
          >
            <Plug size={13} />
            {snapshot?.enabled ? "Disconnect MIDI" : "Connect MIDI"}
          </Button>
          {snapshot?.enabled && (
            <Text size="small">
              {snapshot?.status.connected
                ? `${snapshot.status.ports.length} ${snapshot.status.ports.length === 1 ? "input" : "inputs"} / ${snapshot.status.outputs?.length ?? 0} ${snapshot.status.outputs?.length === 1 ? "output" : "outputs"}`
                : "Waiting for the live MIDI helper"}
            </Text>
          )}
        </div>
        <div {...stylex.props(sharingStyles.group)}>
          <Text xstyle={sharingStyles.title}>
            {editing ? "Edit mapping" : "Add mapping"}
          </Text>
          <Fieldset xstyle={sharingStyles.stack} disabled={locked}>
            <Field label="Action" layout="row" xstyle={automationForm.field}>
              <Select
                ref={actionField}
                filterLabel="Filter actions"
                value={action}
                options={[
                  { value: "", label: "Choose action" },
                  ...(action && !available
                    ? [
                        {
                          value: action,
                          label: "Choose an action with a manual trigger",
                          disabled: true,
                        },
                      ]
                    : []),
                  ...Array.from(actions, ([value, label]) => ({
                    value,
                    label,
                  })),
                ]}
                onValueChange={(automationId) =>
                  setMapping((current) => ({ ...current, automationId }))
                }
              />
            </Field>
            <Field
              label="Input device"
              layout="row"
              xstyle={automationForm.field}
            >
              <Select
                value={mapping.port}
                options={[
                  { value: "", label: "Choose MIDI input" },
                  ...(snapshot?.status.ports ?? []).map((port) => ({
                    value: port.id,
                    label: `${port.name}${port.state ? ` · ${port.state}` : ""}`,
                  })),
                  ...(mapping.port &&
                  !snapshot?.status.ports.some(
                    (port) => port.id === mapping.port,
                  )
                    ? [{ value: mapping.port, label: "Disconnected input" }]
                    : []),
                ]}
                onValueChange={(port) =>
                  setMapping((current) => ({ ...current, port }))
                }
              />
            </Field>
            <Field label="Message" layout="row" xstyle={automationForm.field}>
              <Select
                value={mapping.kind}
                options={[
                  { value: "note", label: "Note" },
                  { value: "control", label: "Control change" },
                  { value: "program", label: "Program change" },
                ]}
                onValueChange={(kind) => {
                  if (
                    kind === "note" ||
                    kind === "control" ||
                    kind === "program"
                  )
                    setMapping((current) => ({
                      ...current,
                      kind,
                      ...(kind === "program"
                        ? { mode: "change" as const }
                        : current.mode === "fader"
                          ? { mode: "press" as const }
                          : {}),
                    }));
                }}
              />
            </Field>
            <CheckboxField
              label="Any channel"
              disabled={mapping.mode === "fader"}
              checked={mapping.anyChannel ?? false}
              onCheckedChange={(anyChannel) =>
                setMapping((current) => ({ ...current, anyChannel }))
              }
            />
            {!mapping.anyChannel && (
              <NumberField
                label="Channel"
                value={mapping.channel}
                min={1}
                max={16}
                unit=""
                step={1}
                change={(channel) =>
                  setMapping((current) => ({ ...current, channel }))
                }
              />
            )}
            <CheckboxField
              label="Any note / control / program"
              disabled={mapping.mode === "fader"}
              checked={mapping.anyNumber ?? false}
              onCheckedChange={(anyNumber) =>
                setMapping((current) => ({ ...current, anyNumber }))
              }
            />
            {!mapping.anyNumber && (
              <NumberField
                label="Note / control / program"
                value={mapping.number}
                min={0}
                max={127}
                unit=""
                step={1}
                change={(number) =>
                  setMapping((current) => ({ ...current, number }))
                }
              />
            )}
            {mapping.kind === "program" ? (
              <Text tone="muted" size="small">
                Every matching Program Change is submitted; program zero is
                valid.
              </Text>
            ) : (
              <Field label="Trigger" layout="row" xstyle={automationForm.field}>
                <Select
                  value={mapping.mode ?? "press"}
                  options={[
                    { value: "press", label: "Press (rising edge)" },
                    { value: "release", label: "Release" },
                    { value: "change", label: "Every message" },
                    ...(mapping.kind === "control"
                      ? [{ value: "fader", label: "Fader (latest value)" }]
                      : []),
                  ]}
                  onValueChange={(mode) => {
                    if (
                      mode === "press" ||
                      mode === "release" ||
                      mode === "change" ||
                      mode === "fader"
                    )
                      setMapping((current) => ({
                        ...current,
                        mode,
                        ...(mode === "fader"
                          ? { anyChannel: false, anyNumber: false }
                          : {}),
                      }));
                  }}
                />
              </Field>
            )}
            {mapping.mode === "fader" && (
              <Text size="small" tone="muted">
                Fader keeps the latest value up to eight times per second for
                this input, channel and control. Raw MIDI message triggers on
                this control also receive fewer updates. Leave buttons on Press
                or Release.
              </Text>
            )}
            <NumberField
              label="Minimum value"
              value={mapping.minimum ?? 0}
              min={0}
              max={127}
              unit=""
              step={1}
              change={(minimum) =>
                setMapping((current) => ({ ...current, minimum }))
              }
            />
            <NumberField
              label="Maximum value"
              value={mapping.maximum ?? 127}
              min={0}
              max={127}
              unit=""
              step={1}
              change={(maximum) =>
                setMapping((current) => ({ ...current, maximum }))
              }
            />
            <Button
              size="small"
              xstyle={sharingStyles.action}
              disabled={
                !snapshot ||
                !available ||
                !mapping.port ||
                (mapping.minimum ?? 0) > (mapping.maximum ?? 127) ||
                (editing
                  ? !bindings[editing.index] ||
                    sameMapping(mapping, bindings[editing.index])
                  : bindings.length >= 256)
              }
              onClick={() => {
                void save(
                  {
                    enabled: configuration?.enabled ?? false,
                    bindings:
                      editing === null
                        ? [...bindings, mapping]
                        : bindings.map((item, index) =>
                            index === editing.index ? mapping : item,
                          ),
                  },
                  "mapping",
                );
              }}
            >
              {editing === null ? "Add mapping" : "Save mapping"}
            </Button>
          </Fieldset>
          {stale && !saving && (
            <Text role="alert" tone="warning">
              MIDI settings changed.{" "}
              {failed ? "Discard changes" : "Cancel editing"} and review the
              latest mappings.
            </Text>
          )}
          {failed?.kind === "mapping" && !stale && (
            <Button
              variant="quiet"
              size="small"
              disabled={saving}
              onClick={() => {
                resetMapping();
                setFailed({ ...failed, kind: "settings" });
              }}
            >
              Continue editing mappings
            </Button>
          )}
          {editing && failed?.kind !== "mapping" && (
            <Button
              variant="quiet"
              size="small"
              disabled={saving}
              onClick={resetMapping}
            >
              Cancel editing
            </Button>
          )}
          <Button
            xstyle={sharingStyles.action}
            size="small"
            disabled={
              learning.status === "idle" &&
              (settingsLocked ||
                !!failed ||
                !snapshot?.enabled ||
                !snapshot.status.connected ||
                !available ||
                bindings.length >= 256)
            }
            onClick={() => {
              if (learning.status === "idle") learner.start(action);
              else learner.stop();
            }}
          >
            <Radio size={13} />
            {learning.status !== "idle"
              ? "Cancel learning"
              : "Learn MIDI press"}
          </Button>
          {learning.status !== "idle" && (
            <Text as="output">
              {learningDeadline !== undefined && learningDeadline <= now
                ? "Learning expired. Cancel and start again."
                : learning.status === "learning" &&
                    snapshot?.status.learningSessionId === learning.sessionId
                  ? "Send the note, control or program to assign. Learning lasts 30 seconds."
                  : "Preparing MIDI learning…"}
            </Text>
          )}
        </div>
        {!bindings.length && snapshot && (
          <Text tone="muted" size="small">
            No MIDI mappings yet.
          </Text>
        )}
        {bindings.map((binding, index) => (
          <div
            key={`${binding.automationId}:${index}`}
            {...stylex.props(sharingStyles.entry, stylex.defaultMarker())}
          >
            <span {...stylex.props(sharingStyles.content)}>
              <Text size="small">
                {actions.get(binding.automationId) ??
                  definitions.find(
                    (item) => item.definition.id === binding.automationId,
                  )?.definition.name ??
                  "Unavailable action"}
              </Text>
              {!actions.has(binding.automationId) && (
                <Text tone="warning" size="small">
                  Choose an action with a manual trigger or remove this mapping.
                </Text>
              )}
              <span {...stylex.props(sharingStyles.metadata)}>
                <span>
                  {snapshot?.status.ports.find(
                    (port) => port.id === binding.port,
                  )?.name ?? "Disconnected input"}
                </span>
                <span>
                  {binding.kind === "program"
                    ? "every program"
                    : (binding.mode ?? "press")}
                </span>
                <span>
                  {binding.kind} {binding.anyNumber ? "any" : binding.number}
                </span>
                <span>
                  Channel {binding.anyChannel ? "any" : binding.channel}
                </span>
              </span>
            </span>
            <CheckboxField
              label="Enabled"
              checked={binding.enabled !== false}
              disabled={settingsLocked || !!failed}
              onCheckedChange={(enabled) =>
                void save({
                  enabled: configuration?.enabled ?? false,
                  bindings: bindings.map((item, at) =>
                    at === index ? { ...item, enabled } : item,
                  ),
                })
              }
            />
            <Button
              size="small"
              variant="quiet"
              disabled={settingsLocked}
              onClick={() => {
                if (!snapshot) return;
                setNotice("");
                focusAfter.current = "mapping";
                setEditing({
                  index,
                  revision: snapshot.revision,
                  previousDraft: mapping,
                });
                setMapping(binding);
              }}
            >
              Edit
            </Button>
            <IconButton
              xstyle={sharingStyles.rowAction}
              variant="quiet"
              label={`Remove MIDI mapping ${binding.automationId}`}
              title="Remove mapping"
              disabled={settingsLocked}
              onClick={() => {
                void save({
                  enabled: configuration?.enabled ?? false,
                  bindings: bindings.filter((item) => item !== binding),
                });
              }}
            >
              <Trash2 size={13} />
            </IconButton>
          </div>
        ))}
      </div>
    </SharingSection>
  );
}
const styles = stylex.create({
  stack: { display: "flex", flexDirection: "column", gap: space.md },
});
