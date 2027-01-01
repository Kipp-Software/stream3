import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import * as Schema from "effect/Schema";
import * as stylex from "@stylexjs/stylex";
import { Play, RotateCcw, StepForward } from "lucide-react";
import type { Stream3Client } from "@stream3/client";
import {
  AutomationRuntimeFieldsSchema,
  automationPreviewMockable,
  automationStepSummary,
  type AutomationDebugRequest,
  type AutomationDebugResult,
  type AutomationDefinition,
  type AutomationRuntimeFields,
  type AutomationPreviewOutcome,
} from "@stream3/contracts";
import { Button } from "../../ui/Button";
import { Field, Input, Textarea } from "../../ui/Field";
import { Text } from "../../ui/Text";
import { Select } from "../../ui/Select";
import { Section } from "../../ui/Section";
import { CheckboxField } from "../../ui/Checkbox";
import { space, colors } from "../../ui/tokens.stylex";
import { transitionDebug, debugSnapshot } from "./debug-state";
import { SavedScenarios } from "./SavedScenarios";

type MockDraft = {
  automationId: string;
  stepIndex: number;
  type: AutomationPreviewOutcome["type"];
  text: string;
  identity: string;
};
export function PreviewDebugger({
  client,
  definition,
  revision,
  fields,
  actionArguments,
  disabled,
}: {
  client: Stream3Client;
  definition: AutomationDefinition;
  revision: number;
  fields: AutomationRuntimeFields | null;
  actionArguments?: AutomationRuntimeFields;
  disabled: boolean;
}) {
  const [state, dispatch] = useReducer(transitionDebug, {
    type: "idle",
    generation: 0,
  });
  const [mocks, setMocks] = useState<Record<string, MockDraft>>({});
  const [inspection, setInspection] = useState<{
    fingerprint: string;
    result: AutomationDebugResult;
  } | null>(null);
  const [selectedMock, setSelectedMock] = useState("");
  const [breakpoints, setBreakpoints] = useState<number[]>([]);
  const [query, setQuery] = useState("");
  const [configError, setConfigError] = useState("");
  const controller = useRef<AbortController | null>(null);
  const snapshot = debugSnapshot(state);
  const pending = state.type === "pending";
  const fingerprint = JSON.stringify({
    definition,
    revision,
    fields,
    actionArguments,
    disabled,
  });
  const [previousInputs, setPreviousInputs] = useState<
    readonly unknown[] | null
  >(null);
  if (previousInputs === null || !Object.is(previousInputs[0], fingerprint)) {
    setPreviousInputs([fingerprint]);
    setConfigError("");
  }
  useEffect(() => {
    controller.current?.abort();
    dispatch({ type: "reset" });

    return () => controller.current?.abort();
  }, [fingerprint]);
  const options = useMemo(() => {
    const entries = new Map<
      string,
      {
        value: string;
        label: string;
        automationId: string;
        stepIndex: number;
        identity: string;
      }
    >();
    definition.steps.forEach((step, stepIndex) => {
      if (!automationPreviewMockable(step)) return;
      const value = `${definition.id}:${stepIndex}`;
      entries.set(value, {
        value,
        label: `${stepIndex + 1}. ${automationStepSummary(step)}`,
        automationId: definition.id,
        stepIndex,
        identity: JSON.stringify(step),
      });
    });
    const inspected =
      snapshot?.result ??
      (inspection?.fingerprint === fingerprint ? inspection.result : undefined);
    inspected?.run.sources?.forEach((source, index) => {
      if (!automationPreviewMockable(inspected.run.steps[index])) return;
      const value = `${source.automationId}:${source.stepIndex}`;
      if (!entries.has(value))
        entries.set(value, {
          value,
          label: `${source.name} / ${source.stepIndex + 1}`,
          automationId: source.automationId,
          stepIndex: source.stepIndex,
          identity: inspected.catalogHash,
        });
    });
    return [...entries.values()];
  }, [definition, snapshot, inspection, fingerprint]);
  const stepFingerprint = JSON.stringify({
    id: definition.id,
    steps: definition.steps,
  });
  const [previousInputs1, setPreviousInputs1] = useState<
    readonly unknown[] | null
  >(null);
  if (
    previousInputs1 === null ||
    !Object.is(previousInputs1[0], stepFingerprint)
  ) {
    setPreviousInputs1([stepFingerprint]);
    setBreakpoints([]);
  }
  const reset = () => {
    controller.current?.abort();
    dispatch({ type: "reset" });
  };
  const changeMock = (next: MockDraft) => {
    const key = `${next.automationId}:${next.stepIndex}`;
    if (!Object.hasOwn(mocks, key) && Object.keys(mocks).length >= 64) {
      setConfigError("Remove a saved mock before adding another (64 maximum).");
      return;
    }
    setMocks((current) => ({ ...current, [key]: next }));
    reset();
    setConfigError("");
  };
  const mockOption =
    options.find((item) => item.value === selectedMock) ?? options[0];
  const savedMock = mockOption ? mocks[mockOption.value] : undefined;
  const mock =
    savedMock?.identity === mockOption?.identity ? savedMock : undefined;
  const run = async (mode: "step" | "continue") => {
    if (!fields || disabled || pending) return;
    let fixtures: AutomationDebugRequest["fixtures"];
    try {
      fixtures = Object.values(mocks)
        .filter((item) =>
          options.some(
            (option) =>
              option.automationId === item.automationId &&
              option.stepIndex === item.stepIndex &&
              option.identity === item.identity,
          ),
        )
        .map((item) => ({
          automationId: item.automationId,
          stepIndex: item.stepIndex,
          outcome:
            item.type === "success"
              ? {
                  type: "success",
                  fields: Schema.decodeUnknownSync(
                    AutomationRuntimeFieldsSchema,
                  )(JSON.parse(item.text)),
                }
              : { type: item.type, message: item.text },
        }));
    } catch {
      setConfigError("Fix the mock result JSON. Your text has been kept.");
      return;
    }
    const previous = snapshot?.result.type === "paused" ? snapshot : undefined;
    const from = previous?.result.executed ?? 0;
    const request: AutomationDebugRequest = {
      id: definition.id,
      expectedRevision: revision,
      seed: previous?.request.seed ?? crypto.randomUUID(),
      startedAt: previous?.request.startedAt ?? Date.now(),
      from,
      limit: mode === "step" ? Math.min(from + 1, 256) : 256,
      fields,
      ...(actionArguments && { arguments: actionArguments }),
      fixtures,
      breakpoints:
        mode === "step"
          ? []
          : breakpoints.map((stepIndex) => ({
              automationId: definition.id,
              name: definition.name,
              stepIndex,
            })),
      ...(previous ? { catalogHash: previous.result.catalogHash } : {}),
    };
    const generation = state.generation + 1;
    const abort = new AbortController();
    controller.current?.abort();
    controller.current = abort;
    dispatch({ type: "request", request });
    setConfigError("");
    try {
      const result = await client.request(
        "/api/automation-drafts/debug",
        request,
        { signal: abort.signal },
      );
      if (!abort.signal.aborted) {
        setInspection({ fingerprint, result });
        dispatch({ type: "resolve", generation, result });
      }
    } catch (error) {
      if (!abort.signal.aborted)
        dispatch({
          type: "reject",
          generation,
          message: error instanceof Error ? error.message : "Preview failed",
        });
    }
  };
  const result = snapshot?.result;
  const visibleFields = Object.entries(result?.fields ?? {}).filter(
    ([key, value]) =>
      `${key} ${JSON.stringify(value)}`
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  return (
    <Section title="Step through preview" open={false}>
      <Text size="small" tone="muted">
        Uses sample values and mocked results. No live effects. Mock edits
        restart the preview.
      </Text>
      <div {...stylex.props(styles.actions)}>
        <Button
          size="small"
          disabled={disabled || !fields || pending}
          onClick={() => void run("step")}
        >
          <StepForward size={14} />
          Step
        </Button>
        <Button
          size="small"
          disabled={disabled || !fields || pending}
          onClick={() => void run("continue")}
        >
          <Play size={14} />
          Continue
        </Button>
        <Button
          size="small"
          variant="quiet"
          onClick={reset}
          disabled={!snapshot && !pending}
        >
          <RotateCcw size={14} />
          Restart
        </Button>
        <Text size="small" tone="muted">
          {pending
            ? "Evaluating…"
            : result
              ? `${result.executed} instructions`
              : "Ready"}
        </Text>
      </div>
      {(configError || state.type === "error") && (
        <Text role="alert" tone="danger" size="small">
          {configError || (state.type === "error" ? state.message : "")}
        </Text>
      )}
      {result?.type === "failed" && (
        <Text role="alert" tone="danger" size="small">
          {result.message}
        </Text>
      )}
      {result?.type === "completed" && (
        <Text size="small">Preview complete</Text>
      )}
      {result?.type === "paused" && (
        <Text size="small">
          {result.reason === "fixture"
            ? "Mock result needed"
            : result.reason === "breakpoint"
              ? "Breakpoint"
              : "Next"}
          : {result.source.name} / step {result.source.stepIndex + 1}
        </Text>
      )}
      <Section title="Mock results" open={false}>
        <Field label="Step">
          <Select
            value={mockOption?.value ?? ""}
            options={options}
            onValueChange={(value) => setSelectedMock(value ?? "")}
          />
        </Field>
        {mockOption && (
          <>
            {savedMock && !mock && (
              <Text size="small" tone="muted">
                This step changed. Enable its saved mock again to reuse the
                retained text.
              </Text>
            )}
            <CheckboxField
              label="Use mocked outcome"
              checked={!!mock}
              disabled={pending}
              onCheckedChange={(checked) => {
                if (checked)
                  changeMock({
                    automationId: mockOption.automationId,
                    stepIndex: mockOption.stepIndex,
                    type: savedMock?.type ?? "success",
                    text: savedMock?.text ?? "{}",
                    identity: mockOption.identity,
                  });
                else {
                  setMocks((current) =>
                    Object.fromEntries(
                      Object.entries(current).filter(
                        ([key]) => key !== mockOption.value,
                      ),
                    ),
                  );
                  reset();
                }
              }}
            />
            {mock && (
              <>
                <Field label="Outcome">
                  <Select
                    value={mock.type}
                    options={[
                      { value: "success", label: "Success" },
                      { value: "failure", label: "Confirmed failure" },
                      { value: "unknown", label: "Unknown outcome" },
                    ]}
                    onValueChange={(value) => {
                      if (
                        value === "success" ||
                        value === "failure" ||
                        value === "unknown"
                      )
                        changeMock({
                          ...mock,
                          type: value,
                          text: value === "success" ? "{}" : "Mocked outcome",
                        });
                    }}
                  />
                </Field>
                <Field
                  label={
                    mock.type === "success" ? "Result fields JSON" : "Message"
                  }
                >
                  <Textarea
                    rows={3}
                    value={mock.text}
                    onChange={(event) =>
                      changeMock({ ...mock, text: event.target.value })
                    }
                  />
                </Field>
              </>
            )}
          </>
        )}
      </Section>
      <Section title="Breakpoints" open={false}>
        {definition.steps.map((step, index) => (
          <CheckboxField
            key={index}
            label={`${index + 1}. ${automationStepSummary(step)}`}
            disabled={pending}
            checked={breakpoints.includes(index)}
            onCheckedChange={(checked) =>
              setBreakpoints((current) =>
                checked
                  ? [...current, index]
                  : current.filter((value) => value !== index),
              )
            }
          />
        ))}
      </Section>
      {result && (
        <>
          <Section
            title="Current values"
            hint={String(Object.keys(result.fields).length)}
          >
            <Input
              aria-label="Search preview values"
              placeholder="Find a value…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            {visibleFields.slice(0, 50).map(([key, value]) => (
              <div key={key} {...stylex.props(styles.value)}>
                <Text size="small">{key}</Text>
                <code {...stylex.props(styles.code)}>
                  {JSON.stringify(value)}
                </code>
              </div>
            ))}
            {visibleFields.length > 50 && (
              <Text size="small" tone="muted">
                Showing 50 values. Refine the search.
              </Text>
            )}
            {!visibleFields.length && (
              <Text size="small" tone="muted">
                No matching values.
              </Text>
            )}
          </Section>
          <Section title="Trace" open={false}>
            {result.run.log.map((entry) => (
              <div key={entry.index} {...stylex.props(styles.value)}>
                <Text size="small">
                  {entry.index + 1}. {entry.type} / {entry.status}
                </Text>
                <Text size="small" tone="muted">
                  {entry.message}
                </Text>
              </div>
            ))}
          </Section>
        </>
      )}
      <SavedScenarios
        client={client}
        automationId={definition.id}
        revision={revision}
        disabled={disabled || pending}
        snapshot={snapshot}
      />
    </Section>
  );
}
const styles = stylex.create({
  actions: {
    display: "flex",
    alignItems: "center",
    gap: space.xs,
    flexWrap: "wrap",
    paddingBlock: space.sm,
  },
  value: {
    display: "flex",
    flexDirection: "column",
    gap: space.xs,
    paddingBlock: space.xs,
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors["--line"],
  },
  code: {
    fontSize: 12,
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
    color: colors["--muted"],
  },
});
