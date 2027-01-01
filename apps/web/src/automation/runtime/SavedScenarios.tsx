import { useEffect, useRef, useState } from "react";
import * as Schema from "effect/Schema";
import * as stylex from "@stylexjs/stylex";
import { FlaskConical, Play, Plus, Trash2, X } from "lucide-react";
import type { Stream3Client } from "@stream3/client";
import {
  AutomationScenarioContentSchema,
  type ApiOutput,
  type AutomationScenario,
  type AutomationScenarioContent,
} from "@stream3/contracts";
import { Button, IconButton } from "../../ui/Button";
import { Field, Input, Textarea } from "../../ui/Field";
import { Fieldset } from "../../ui/Fieldset";
import { Select } from "../../ui/Select";
import { Section } from "../../ui/Section";
import { Text } from "../../ui/Text";
import { space, colors } from "../../ui/tokens.stylex";
import { RuntimeValueEditor } from "../editor/RuntimeValueEditor";
import type { DebugSnapshot } from "./debug-state";

type Editor = {
  content: AutomationScenarioContent;
  revision: number;
  fields: string;
  arguments?: string;
  fixtures: string;
};
const editScenario = (
  content: AutomationScenarioContent,
  revision: number,
): Editor => ({
  content,
  revision,
  fields: JSON.stringify(content.fields, null, 2),
  arguments: JSON.stringify(content.arguments, null, 2),
  fixtures: JSON.stringify(content.fixtures, null, 2),
});

export function SavedScenarios({
  client,
  automationId,
  revision,
  disabled,
  snapshot,
}: {
  client: Stream3Client;
  automationId: string;
  revision: number;
  disabled: boolean;
  snapshot?: DebugSnapshot;
}) {
  const [open, setOpen] = useState(false);
  const [list, setList] =
    useState<ApiOutput<"/api/automation-scenarios/list"> | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const operation = useRef<AbortController | null>(null);
  const [previousInputs, setPreviousInputs] = useState<
    readonly unknown[] | null
  >(null);
  if (
    previousInputs === null ||
    !Object.is(previousInputs[0], client) ||
    !Object.is(previousInputs[1], automationId)
  ) {
    setPreviousInputs([client, automationId]);
    setList(null);
    setEditor(null);
    setError("");
    setLoadError("");
  }
  const [previousInputs1, setPreviousInputs1] = useState<
    readonly unknown[] | null
  >(null);
  if (
    previousInputs1 === null ||
    !Object.is(previousInputs1[0], client) ||
    !Object.is(previousInputs1[1], automationId) ||
    !Object.is(previousInputs1[2], revision) ||
    !Object.is(previousInputs1[3], disabled)
  ) {
    setPreviousInputs1([client, automationId, revision, disabled]);
    setPending(false);
  }
  useEffect(() => {
    operation.current?.abort();
    operation.current = null;

    return () => operation.current?.abort();
  }, [client, automationId, revision, disabled]);
  const currentSnapshot =
    snapshot?.request.id === automationId &&
    snapshot.request.expectedRevision === revision
      ? snapshot
      : undefined;
  useEffect(() => {
    if (!open || disabled || pending) return;
    const abort = new AbortController();
    void client
      .request(
        "/api/automation-scenarios/list",
        { automationId },
        { signal: abort.signal },
      )
      .then((value) => {
        if (!abort.signal.aborted) {
          setList(value);
          setLoadError("");
        }
      })
      .catch((cause: unknown) => {
        if (!abort.signal.aborted)
          setLoadError(
            cause instanceof Error ? cause.message : "Could not load scenarios",
          );
      });
    return () => abort.abort();
  }, [client, automationId, revision, disabled, open, refresh, pending]);
  const perform = async (fn: (signal: AbortSignal) => Promise<void>) => {
    if (operation.current || disabled) return;
    const abort = new AbortController();
    operation.current = abort;
    setPending(true);
    setError("");
    try {
      await fn(abort.signal);
      if (!abort.signal.aborted) setRefresh((x) => x + 1);
    } catch (cause) {
      if (!abort.signal.aborted)
        setError(
          cause instanceof Error ? cause.message : "Scenario request failed",
        );
    } finally {
      if (operation.current === abort) {
        operation.current = null;
        setPending(false);
      }
    }
  };
  const run = async (scenario: AutomationScenario, signal: AbortSignal) => {
    const lastResult = await client.request(
      "/api/automation-scenarios/run",
      { id: scenario.content.id, expectedRevision: scenario.revision },
      { signal },
    );
    if (!signal.aborted)
      setList(
        (current) =>
          current && {
            scenarios: current.scenarios.map((row) =>
              row.scenario.content.id === scenario.content.id
                ? {
                    stale: lastResult.status === "stale",
                    scenario: { ...row.scenario, lastResult },
                  }
                : row,
            ),
          },
      );
  };
  return (
    <Section
      title="Saved scenarios"
      icon={<FlaskConical size={13} />}
      expanded={open}
      onExpandedChange={setOpen}
      hint={list ? String(list.scenarios.length) : undefined}
    >
      <Text size="small" tone="muted">
        Test saved actions with sample inputs and mocks. No live effects.
      </Text>
      {disabled && (
        <Text size="small" tone="muted">
          Save the action and connect to Studio to manage scenarios.
        </Text>
      )}
      {(error || loadError) && (
        <Text role="alert" tone="danger" size="small">
          {error || loadError}
        </Text>
      )}
      <div {...stylex.props(styles.row)}>
        <Button
          size="small"
          disabled={
            disabled ||
            pending ||
            !!editor ||
            !currentSnapshot ||
            (list?.scenarios.length ?? 0) >= 16
          }
          onClick={() => {
            if (!currentSnapshot) return;
            const { request, result } = currentSnapshot;
            setEditor(
              editScenario(
                {
                  id: crypto.randomUUID(),
                  automationId,
                  name: "New scenario",
                  fields: request.fields,
                  ...(request.arguments && { arguments: request.arguments }),
                  fixtures: request.fixtures,
                  seed: request.seed,
                  startedAt: request.startedAt,
                  expectations: [
                    {
                      type: "completion",
                      outcome:
                        result.type === "failed" ? "failed" : "completed",
                    },
                  ],
                },
                0,
              ),
            );
          }}
        >
          <Plus size={13} /> Save preview as test
        </Button>
        <Button
          size="small"
          variant="quiet"
          disabled={disabled || pending || !!editor || !list?.scenarios.length}
          onClick={() =>
            void perform(async (signal) => {
              for (const row of list?.scenarios ?? []) {
                if (signal.aborted) break;
                await run(row.scenario, signal);
              }
            })
          }
        >
          <Play size={13} />
          {pending ? "Working…" : "Run all"}
        </Button>
      </div>
      {!snapshot && !list?.scenarios.length && (
        <Text size="small" tone="muted">
          Step through a preview above, then save its inputs and mocks here.
        </Text>
      )}
      {list?.scenarios.map(({ scenario, stale }) => (
        <div key={scenario.content.id} {...stylex.props(styles.item)}>
          <div {...stylex.props(styles.row)}>
            <Button
              variant="quiet"
              size="small"
              disabled={disabled || !!editor || pending}
              onClick={() =>
                setEditor(editScenario(scenario.content, scenario.revision))
              }
            >
              {scenario.content.name}
            </Button>
            <Text
              size="small"
              tone={
                scenario.lastResult?.status === "failed" ? "danger" : "muted"
              }
            >
              {scenario.lastResult?.status === "stale"
                ? "Review mocks"
                : stale
                  ? "Needs rerun"
                  : scenario.lastResult?.status === "passed"
                    ? "Passed"
                    : scenario.lastResult?.status === "failed"
                      ? "Failed"
                      : scenario.lastResult?.status === "stale"
                        ? "Review mocks"
                        : "Not tested"}
            </Text>
            <IconButton
              variant="quiet"
              label={`Run ${scenario.content.name}`}
              title="Run scenario"
              disabled={disabled || pending || !!editor}
              onClick={() => void perform((signal) => run(scenario, signal))}
            >
              <Play size={13} />
            </IconButton>
          </div>
          {scenario.lastResult && (
            <Section
              title={`Last result / action revision ${scenario.lastResult.actionRevision}`}
              variant="item"
              open={false}
            >
              <Text size="small" tone="muted">
                {new Date(scenario.lastResult.testedAt).toLocaleString()}
                {stale && scenario.lastResult.status !== "stale"
                  ? " / Saved actions changed since this result."
                  : ""}
              </Text>
              {scenario.lastResult.checks.map((check, index) => (
                <Text
                  key={index}
                  size="small"
                  tone={check.passed ? "muted" : "danger"}
                >
                  {check.passed ? "Pass" : "Fail"}: {check.message}
                </Text>
              ))}
            </Section>
          )}
        </div>
      ))}
      {editor && (
        <Fieldset disabled={disabled || pending} xstyle={styles.editor}>
          <Field label="Test name">
            <Input
              maxLength={100}
              value={editor.content.name}
              onChange={(e) =>
                setEditor({
                  ...editor,
                  content: { ...editor.content, name: e.target.value },
                })
              }
            />
          </Field>
          <Section title="Inputs and mocks" open={false}>
            <Field label="Sample fields JSON">
              <Textarea
                rows={3}
                value={editor.fields}
                onChange={(e) =>
                  setEditor({ ...editor, fields: e.target.value })
                }
              />
            </Field>
            {editor.arguments !== undefined && (
              <Field label="Action arguments JSON">
                <Textarea
                  rows={3}
                  value={editor.arguments}
                  onChange={(e) =>
                    setEditor({ ...editor, arguments: e.target.value })
                  }
                />
              </Field>
            )}
            <Field label="Mock outcomes JSON">
              <Textarea
                rows={3}
                value={editor.fixtures}
                onChange={(e) =>
                  setEditor({ ...editor, fixtures: e.target.value })
                }
              />
            </Field>
            <Text size="small" tone="muted">
              Saving binds these mocks to the current saved steps. Review them
              after moving or changing a step.
            </Text>
          </Section>
          <Section title="Expected results">
            {editor.content.expectations.map((expectation, index) => (
              <div key={index} {...stylex.props(styles.item)}>
                <div {...stylex.props(styles.row)}>
                  <Text size="small">
                    {expectation.type === "completion"
                      ? "Completion"
                      : "Value equals"}
                  </Text>
                  <IconButton
                    variant="quiet"
                    title="Remove expectation"
                    label={`Remove expectation ${index + 1}`}
                    disabled={editor.content.expectations.length === 1}
                    onClick={() =>
                      setEditor({
                        ...editor,
                        content: {
                          ...editor.content,
                          expectations: editor.content.expectations.filter(
                            (_, i) => i !== index,
                          ),
                        },
                      })
                    }
                  >
                    <X size={12} />
                  </IconButton>
                </div>
                {expectation.type === "completion" ? (
                  <Select
                    aria-label="Expected completion"
                    value={expectation.outcome}
                    options={[
                      { value: "completed", label: "Completes" },
                      { value: "failed", label: "Fails" },
                    ]}
                    onValueChange={(value) => {
                      if (value === "completed" || value === "failed")
                        setEditor({
                          ...editor,
                          content: {
                            ...editor.content,
                            expectations: editor.content.expectations.map(
                              (old, i) =>
                                i === index
                                  ? { ...expectation, outcome: value }
                                  : old,
                            ),
                          },
                        });
                    }}
                  />
                ) : (
                  <>
                    <Input
                      aria-label="Expected field"
                      placeholder="local.total"
                      value={expectation.field}
                      onChange={(e) =>
                        setEditor({
                          ...editor,
                          content: {
                            ...editor.content,
                            expectations: editor.content.expectations.map(
                              (old, i) =>
                                i === index
                                  ? { ...expectation, field: e.target.value }
                                  : old,
                            ),
                          },
                        })
                      }
                    />
                    <RuntimeValueEditor
                      value={expectation.value}
                      change={(value) =>
                        setEditor({
                          ...editor,
                          content: {
                            ...editor.content,
                            expectations: editor.content.expectations.map(
                              (old, i) =>
                                i === index ? { ...expectation, value } : old,
                            ),
                          },
                        })
                      }
                    />
                  </>
                )}
              </div>
            ))}
            <Button
              size="small"
              variant="quiet"
              disabled={editor.content.expectations.length >= 64}
              onClick={() =>
                setEditor({
                  ...editor,
                  content: {
                    ...editor.content,
                    expectations: [
                      ...editor.content.expectations,
                      { type: "value", field: "", value: "" },
                    ],
                  },
                })
              }
            >
              <Plus size={12} />
              Check a value
            </Button>
          </Section>
          <div {...stylex.props(styles.row)}>
            <Button
              size="small"
              onClick={() =>
                void perform(async (signal) => {
                  let content: AutomationScenarioContent;
                  try {
                    content = Schema.decodeUnknownSync(
                      AutomationScenarioContentSchema,
                    )({
                      ...editor.content,
                      fields: JSON.parse(editor.fields),
                      ...(editor.arguments !== undefined && {
                        arguments: JSON.parse(editor.arguments),
                      }),
                      fixtures: JSON.parse(editor.fixtures),
                    });
                  } catch {
                    throw new Error(
                      "Check the name, JSON, and expected fields. Your edits have been kept.",
                    );
                  }
                  await client.request(
                    "/api/automation-scenarios/save",
                    {
                      content,
                      expectedRevision: editor.revision,
                      expectedActionRevision: revision,
                    },
                    { signal },
                  );
                  if (!signal.aborted) setEditor(null);
                })
              }
            >
              Save test
            </Button>
            <Button
              size="small"
              variant="quiet"
              onClick={() => setEditor(null)}
            >
              Cancel
            </Button>
            {editor.revision > 0 && (
              <Button
                size="small"
                variant="quiet"
                onClick={() =>
                  void perform(async (signal) => {
                    await client.request(
                      "/api/automation-scenarios/delete",
                      {
                        id: editor.content.id,
                        expectedRevision: editor.revision,
                      },
                      { signal },
                    );
                    if (!signal.aborted) setEditor(null);
                  })
                }
              >
                <Trash2 size={12} />
                Delete test
              </Button>
            )}
          </div>
        </Fieldset>
      )}
    </Section>
  );
}
const styles = stylex.create({
  row: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: space.sm,
  },
  item: {
    display: "flex",
    flexDirection: "column",
    gap: space.xs,
    paddingBlock: space.xs,
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors["--line"],
  },
  editor: {
    display: "flex",
    flexDirection: "column",
    gap: space.sm,
    minWidth: 0,
  },
});
