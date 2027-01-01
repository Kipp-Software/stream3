import {
  defaultVariables,
  goalFields,
  goalProblem,
  metricKeyPattern,
  resolveGoal,
  type LayerPatch,
  type MetricsSnapshot,
  type OverlayLayer,
} from "@stream3/contracts";
import * as stylex from "@stylexjs/stylex";
import { useEffect, useRef, useState } from "react";
import { NumberField } from "../ui/NumberField";
import { SegmentedControl } from "../ui/SegmentedControl";
import { Select } from "../ui/Select";
import { Text } from "../ui/Text";
import { TokenButton, TokenList } from "../ui/TokenButton";
import { colors, shape, space, type } from "../ui/tokens.stylex";
import type { FieldSession } from "./field-input";
import { ReferenceEditor, type ReferenceEditorHandle } from "./ReferenceEditor";
import { referenceCatalog } from "./reference-editing";
import { VariableBuilder } from "./VariableBuilder";
import { variableBindingPatch } from "./variable-builder";

type Props = {
  layer: OverlayLayer;
  fields?: FieldSession;
  reviewField?: boolean;
  metrics?: MetricsSnapshot;
  edit: (patch: LayerPatch) => void;
};

export function GoalCaption({ layer, edit, metrics, reviewField }: Props) {
  const input = useRef<ReferenceEditorHandle>(null);
  const progress = layer.kind === "progress";
  const choices = progress || layer.binding ? goalFields : [];
  useEffect(() => {
    if (reviewField) input.current?.focus();
  }, [reviewField]);
  return (
    <div {...stylex.props(styles.caption)}>
      {progress && <Text size="small">Caption</Text>}
      <ReferenceEditor
        ref={input}
        label={progress ? "Goal caption" : "Layer text"}
        value={layer.text}
        maxLength={2000}
        mode="template"
        multiline
        references={referenceCatalog(
          metrics,
          metrics?.definitions ?? defaultVariables,
          choices,
        )}
        onChange={(text) => edit({ text })}
        placeholder="Write something…"
      />
      {choices.length > 0 && (
        <TokenList label="Caption fields">
          {choices.map((field) => (
            <TokenButton
              key={field}
              type="button"
              title={`Insert {${field}}`}
              aria-label={`Insert {${field}}`}
              xstyle={styles.token}
              onClick={() => input.current?.insert(`{${field}}`)}
            >
              {field[0].toUpperCase() + field.slice(1)}
            </TokenButton>
          ))}
        </TokenList>
      )}
    </div>
  );
}

export function GoalTarget({ layer, fields, edit }: Props) {
  return (
    <NumberField
      label="Target"
      name="Variable goal target"
      unit=""
      value={layer.binding?.target ?? fields?.input?.target ?? 100}
      min={1}
      max={1_000_000_000}
      disabled={!layer.binding}
      xstyle={styles.number}
      change={(target) =>
        edit(
          variableBindingPatch(layer, layer.binding?.expression ?? "", target),
        )
      }
    />
  );
}

const modes = [
  { value: "metric", label: "Metric" },
  { value: "manual", label: "Manual" },
  { value: "custom", label: "Custom" },
] as const;
type Mode = (typeof modes)[number]["value"];

// A literal, a single reference and an arithmetic expression all travel
// through the same binding contract and draft history.
function goalMode(expression: string): Mode {
  if (!expression || metricKeyPattern.test(expression)) return "metric";
  return /^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(expression) ? "manual" : "custom";
}

export function GoalEditor(props: Props) {
  const { layer, fields, reviewField, metrics, edit } = props;
  const select = useRef<HTMLButtonElement>(null);
  const [custom, setCustom] = useState(false);
  const previous = useRef<Partial<Record<Mode, string>>>({});
  const expression = layer.binding?.expression.trim() ?? "";
  const mode = custom || fields?.input ? "custom" : goalMode(expression);
  const goal = resolveGoal(layer, metrics);
  const issue = goalProblem(layer);
  const reviewCounts =
    reviewField && (!!fields?.input?.diagnostic || issue?.field === "counts");
  useEffect(() => {
    if (reviewCounts) select.current?.focus();
  }, [reviewCounts]);

  const options = [
    ...(metrics?.definitions ?? defaultVariables)
      .filter(({ name }) => {
        const value = metrics?.variables[name]?.value;
        return value == null || typeof value === "number";
      })
      .map(({ name }) => ({ value: name, label: name })),
    ...Object.values(metrics?.metrics ?? {})
      .filter(({ type }) => type === "number")
      .map(({ key }) => ({ value: key, label: key })),
  ];
  const unknown =
    mode === "metric" &&
    expression &&
    !options.some(({ value }) => value === expression);
  const bind = (value: string) => edit(variableBindingPatch(layer, value));
  const chooseMode = (next: Mode) => {
    previous.current[mode] = expression;
    setCustom(next === "custom");
    const remembered = previous.current[next];
    if (next === "metric") bind(remembered || options[0]?.value || "");
    else if (next === "manual")
      bind(
        remembered ||
          (typeof goal.current === "number" ? String(goal.current) : "0"),
      );
    else if (remembered) bind(remembered);
  };

  return (
    <>
      <div {...stylex.props(styles.row)}>
        <Text size="small">Counts</Text>
        <SegmentedControl
          label="Goal counts"
          value={mode}
          options={modes}
          disabled={!!fields?.input?.diagnostic}
          onValueChange={chooseMode}
          xstyle={styles.modes}
        />
      </div>
      {mode === "metric" && (
        <Select
          ref={select}
          aria-label="Goal metric"
          filterLabel="Filter goal metrics"
          value={expression}
          options={[
            { value: "", label: "Choose a metric…" },
            ...(unknown ? [{ value: expression, label: expression }] : []),
            ...options,
          ]}
          onValueChange={bind}
        />
      )}
      {mode === "custom" && (
        <VariableBuilder
          layer={layer}
          fields={fields}
          reviewField={reviewCounts}
          snapshot={metrics}
        />
      )}
      <div {...stylex.props(styles.counts)}>
        {mode === "manual" ? (
          <NumberField
            label="Current"
            name="Goal current"
            value={Number(expression)}
            min={-1_000_000_000}
            max={1_000_000_000}
            xstyle={styles.number}
            unit=""
            change={(value) => bind(String(value))}
          />
        ) : (
          <div {...stylex.props(styles.row)}>
            <Text size="small" tone="muted">
              Current
            </Text>
            <output aria-label="Goal current" {...stylex.props(styles.reading)}>
              {goal.current ?? "—"}
            </output>
          </div>
        )}
        <GoalTarget {...props} />
      </div>
      <output aria-label="Goal preview" {...stylex.props(styles.preview)}>
        <span aria-hidden="true" {...stylex.props(styles.fill(goal.fill))} />
        <span {...stylex.props(styles.label)}>{goal.caption}</span>
      </output>
      {issue &&
      !fields?.input?.diagnostic &&
      !(mode === "custom" && goal.reading?.error) ? (
        <Text size="small" tone="danger">
          {issue.message}
        </Text>
      ) : goal.reading?.status === "stale" ? (
        <Text size="small" tone="muted">
          Count may be stale or incomplete.
        </Text>
      ) : goal.reading && goal.current == null && mode === "metric" ? (
        <Text size="small" tone="muted">
          {unknown
            ? "Choose a numeric metric or switch to Manual."
            : "Waiting for a count."}
        </Text>
      ) : null}
      <GoalCaption
        {...props}
        reviewField={
          reviewField &&
          !fields?.input?.diagnostic &&
          issue?.field === "caption"
        }
      />
    </>
  );
}

const styles = stylex.create({
  row: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: space.xs,
    minWidth: 0,
  },
  modes: {
    backgroundColor: colors["--input"],
    borderRadius: shape.control,
  },
  counts: {
    display: "grid",
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    gap: space.md,
  },
  number: { backgroundColor: colors["--input"] },
  reading: { fontVariantNumeric: "tabular-nums", overflowWrap: "anywhere" },
  preview: {
    position: "relative",
    display: "grid",
    alignItems: "center",
    justifyItems: "center",
    minHeight: 28,
    maxHeight: 64,
    paddingBlock: space.xs,
    paddingInline: space.sm,
    backgroundColor: colors["--hover"],
    borderRadius: shape.control,
    overflow: "hidden",
  },
  fill: (percent: number) => ({
    position: "absolute",
    height: "100%",
    left: 0,
    width: `${percent}%`,
    backgroundColor: colors["--accent"],
    opacity: 0.3,
  }),
  label: {
    position: "relative",
    fontSize: type.label,
    fontWeight: 600,
    textAlign: "center",
    overflowWrap: "anywhere",
    whiteSpace: "pre-wrap",
  },
  caption: { minWidth: 0, display: "grid", gap: space.sm },
  token: { fontFamily: type.family, fontWeight: 500 },
});
