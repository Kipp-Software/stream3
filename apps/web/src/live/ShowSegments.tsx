import { StatusRegion } from "../ui/StatusRegion";
import { Play, RotateCcw, Plus, Clapperboard } from "lucide-react";
import * as stylex from "@stylexjs/stylex";
import { styles } from "./production.stylex";
import { Button } from "../ui/Button";
import { Field, Input } from "../ui/Field";
import { Fieldset } from "../ui/Fieldset";
import { Select } from "../ui/Select";
import { CheckboxField } from "../ui/Checkbox";
import { Text } from "../ui/Text";
import { useEffect, useEffectEvent, useState } from "react";
import type { Stream3Client } from "@stream3/client";
import type {
  SegmentState,
  ShowSegment,
  SourceLibrary,
  ApiOutput,
} from "@stream3/contracts";
import { NumberField } from "../ui/NumberField";
import { Section } from "../ui/Section";
export function ShowSegments({
  client,
  state,
  sources,
  scenes,
  busy,
  disabled,
  run,
  setState,
}: {
  client: Stream3Client;
  state: SegmentState;
  sources: SourceLibrary["sources"];
  scenes: ApiOutput<"/api/obs/source-catalog">["scenes"];
  busy: boolean;
  disabled: boolean;
  run: (action: () => Promise<unknown>) => Promise<boolean>;
  setState: (state: SegmentState) => void;
}) {
  const [draft, setDraft] = useState<{
    status: "pending" | "failed";
    revision: number;
    collection: string;
    segments: ShowSegment[];
  } | null>(null);
  const [preview, setPreview] = useState<{
    id: string;
    changes: readonly string[];
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const values = draft?.segments ?? state.segments;
  const valid = values.every(
    (segment) => segment.name.trim() && segment.sceneUuid,
  );
  const saveChanges = useEffectEvent(async () => {
    if (
      !draft ||
      draft.status !== "pending" ||
      !valid ||
      busy ||
      disabled ||
      saving ||
      state.active
    )
      return;
    const sent = draft;
    setSaving(true);
    const ok = await run(async () => {
      const saved = await client.request("/api/obs/segments-save", {
        baseRevision: sent.revision,
        collection: sent.collection,
        segments: sent.segments,
      });
      setState(saved);
      setDraft((current) =>
        current && current.segments !== sent.segments
          ? { ...current, revision: saved.revision }
          : null,
      );
    });
    if (!ok) setDraft((current) => current && { ...current, status: "failed" });
    setSaving(false);
  });
  useEffect(() => {
    if (
      !draft ||
      draft.status !== "pending" ||
      !valid ||
      busy ||
      disabled ||
      saving ||
      state.active
    )
      return;
    const timer = setTimeout(() => void saveChanges(), 400);
    return () => clearTimeout(timer);
  }, [draft, valid, busy, disabled, saving, state.active]);
  function update(segments: ShowSegment[]) {
    setDraft((current) => ({
      status: current?.status ?? "pending",
      revision: current?.revision ?? state.revision,
      collection: current?.collection ?? state.collection,
      segments,
    }));
    setPreview(null);
  }
  return (
    <div {...stylex.props(styles.stack)}>
      {state.active && (
        <div {...stylex.props(styles.segment)}>
          <Text as="p">
            {state.active.name}{" "}
            <Text size="small" tone="muted">
              {state.active.status}
            </Text>
          </Text>
          <Button
            variant="primary"
            disabled={busy}
            onClick={() =>
              void run(async () =>
                setState(
                  await client.request("/api/obs/segment-return", {
                    id: state.active!.id,
                    collection: state.collection,
                  }),
                ),
              )
            }
          >
            <RotateCcw size={14} /> Return
          </Button>
        </div>
      )}
      {(draft || saving) && (
        <Text as="output" paragraph tone="muted" size="small">
          {draft?.status === "failed"
            ? "Changes not saved."
            : !valid
              ? "Name and scene required."
              : saving
                ? "Saving…"
                : "Changes pending…"}
        </Text>
      )}
      {draft?.status === "failed" && (
        <div {...stylex.props(styles.row)}>
          <Button
            size="small"
            disabled={busy || disabled || saving || !valid || !!state.active}
            onClick={() => setDraft({ ...draft, status: "pending" })}
          >
            Retry
          </Button>
          <Button
            size="small"
            variant="quiet"
            disabled={saving}
            onClick={() => setDraft(null)}
          >
            Discard
          </Button>
        </div>
      )}
      <Fieldset
        compact
        disabled={disabled || (busy && !saving) || !!state.active}
      >
        <div {...stylex.props(styles.stack)}>
          {values.map((segment, index) => {
            const edit = (patch: Partial<ShowSegment>) =>
              update(
                values.map((s, i) => (i === index ? { ...s, ...patch } : s)),
              );
            const request = {
              id: segment.id,
              baseRevision: state.revision,
              collection: state.collection,
            };
            return (
              <div key={segment.id} {...stylex.props(styles.segment)}>
                <div {...stylex.props(styles.summary)}>
                  <Clapperboard size={16} aria-hidden="true" />
                  <div {...stylex.props(styles.identity)}>
                    <span {...stylex.props(styles.title)}>{segment.name}</span>
                    <Text size="small" tone="muted">
                      {scenes.find((scene) => scene.value === segment.sceneUuid)
                        ?.label ?? "Scene unavailable"}{" "}
                    </Text>
                  </div>
                </div>
                <div {...stylex.props(styles.row)}>
                  <Button
                    size="small"
                    disabled={!!draft || saving || busy}
                    onClick={() =>
                      void run(async () => {
                        const result = await client.request(
                          "/api/obs/segment-preview",
                          request,
                        );
                        setPreview({ id: segment.id, changes: result.changes });
                      })
                    }
                  >
                    Preview
                  </Button>
                  <Button
                    size="small"
                    variant="primary"
                    disabled={!!draft || saving || busy}
                    onClick={() =>
                      void run(async () => {
                        setState(
                          await client.request("/api/obs/segment-run", request),
                        );
                        setPreview(null);
                      })
                    }
                  >
                    <Play size={13} /> Run
                  </Button>
                  <Button
                    size="small"
                    variant="quiet"
                    onClick={() =>
                      update(values.filter((s) => s.id !== segment.id))
                    }
                  >
                    Delete
                  </Button>
                </div>
                <Section
                  animated
                  title="Settings"
                  open={
                    !state.segments.some((saved) => saved.id === segment.id)
                  }
                >
                  <Field layout="row" label="Name">
                    <Input
                      value={segment.name}
                      maxLength={200}
                      onChange={(e) => edit({ name: e.target.value })}
                    />
                  </Field>
                  <Field layout="row" label="Scene">
                    <Select
                      filterLabel="Filter scenes"
                      value={segment.sceneUuid}
                      options={scenes}
                      onValueChange={(sceneUuid) => edit({ sceneUuid })}
                    />
                  </Field>
                  <Section
                    title={`Audio changes (${segment.audio.length})`}
                    open={false}
                  >
                    <div {...stylex.props(styles.stack)}>
                      {sources
                        .filter((s) => s.audio)
                        .map((source) => {
                          const selected = segment.audio.find(
                            (a) => a.inputUuid === source.inputUuid,
                          );
                          const replace = (
                            next: ShowSegment["audio"][number],
                          ) =>
                            edit({
                              audio: segment.audio.map((a) =>
                                a.inputUuid === source.inputUuid ? next : a,
                              ),
                            });
                          return (
                            <div key={source.inputUuid}>
                              <CheckboxField
                                label={source.inputName}
                                checked={!!selected}
                                onCheckedChange={(on) =>
                                  edit({
                                    audio: on
                                      ? [
                                          ...segment.audio,
                                          {
                                            inputUuid: source.inputUuid,
                                            muted: source.audio!.muted,
                                            volumeDb: source.audio!.volumeDb,
                                          },
                                        ]
                                      : segment.audio.filter(
                                          (a) =>
                                            a.inputUuid !== source.inputUuid,
                                        ),
                                  })
                                }
                              />
                              {selected && (
                                <>
                                  <CheckboxField
                                    label={`Mute ${source.inputName}`}
                                    checked={selected.muted}
                                    onCheckedChange={(muted) =>
                                      replace({ ...selected, muted })
                                    }
                                  />
                                  <NumberField
                                    label="Volume (dB)"
                                    unit=""
                                    min={-100}
                                    max={26}
                                    step={0.1}
                                    value={selected.volumeDb}
                                    change={(volumeDb) =>
                                      replace({ ...selected, volumeDb })
                                    }
                                  />
                                </>
                              )}
                            </div>
                          );
                        })}
                    </div>
                  </Section>
                </Section>
                {preview?.id === segment.id && (
                  <StatusRegion>
                    {preview.changes.length ? (
                      preview.changes.map((change, index) => (
                        <Text as="p" size="small" key={index}>
                          {change}
                        </Text>
                      ))
                    ) : (
                      <Text as="p" size="small">
                        No changes.
                      </Text>
                    )}
                  </StatusRegion>
                )}
              </div>
            );
          })}
          <Button
            disabled={!scenes.length || values.length >= 12}
            onClick={() =>
              update([
                ...values,
                {
                  id: crypto.randomUUID(),
                  name: values.length ? "New segment" : "Be right back",
                  sceneUuid:
                    scenes.find((s) => /^(be right back|brb)$/i.test(s.label))
                      ?.value ??
                    scenes[0]?.value ??
                    "",
                  audio: [],
                },
              ])
            }
          >
            <Plus size={14} /> Add segment
          </Button>
        </div>
      </Fieldset>
    </div>
  );
}
