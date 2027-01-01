import type {
  AutomationRuntimeFields,
  AutomationRun,
  AutomationValue,
} from "@stream3/contracts";
export type RunVariable = {
  id: string;
  name: string;
  source: string;
  value: AutomationValue;
  kind: "text" | "number" | "boolean" | "null" | "array" | "object";
};
const kind = (value: AutomationValue): RunVariable["kind"] =>
  value === null
    ? "null"
    : Array.isArray(value)
      ? "array"
      : typeof value === "object"
        ? "object"
        : typeof value === "string"
          ? "text"
          : typeof value === "number"
            ? "number"
            : "boolean";
/** Display recorded snapshots, never infer a live context by flattening distinct call frames. */
export function inspectRunVariables(
  run: AutomationRun,
): readonly RunVariable[] {
  const rows: RunVariable[] = [];
  const append = (
    id: string,
    source: string,
    fields: AutomationRuntimeFields | undefined,
    prefix = "",
  ) => {
    for (const [name, value] of Object.entries(fields ?? {}))
      rows.push({
        id: `${id}:${name}`,
        name: `${prefix}${name}`,
        source,
        value,
        kind: kind(value),
      });
  };
  append("input", "Trigger", run.input.fields);
  append("arguments", "Arguments", run.arguments, "arg.");
  if (run.dryRun) append("preview", "Preview", run.previewValues);
  run.checkpoint?.context.frames.forEach((frame, index) => {
    const source = `Paused frame ${index + 1}`;
    append(`frame:${index}:locals`, source, frame.locals, "local.");
    append(`frame:${index}:args`, source, frame.args, "arg.");
    append(`frame:${index}:results`, source, frame.results, "result.");
  });
  append("result", "Final result", run.result, "local.");
  for (const log of run.log) {
    const step = log.resolved ?? run.steps[log.index];
    const alias = step && "output" in step ? step.output : undefined;
    append(
      `step:${log.index}`,
      `${step?.type === "log" ? "Trace step" : "Step"} ${log.index + 1}`,
      log.output,
      alias ? `result.${alias}.` : "",
    );
    if (
      step &&
      (step.type === "value" || step.type === "calculate") &&
      log.after !== undefined
    ) {
      const prefix = step.type === "calculate" ? "local" : step.scope;
      append(`step:${log.index}:value`, `Step ${log.index + 1}`, {
        [`${prefix}.${step.key}`]: log.after,
      });
    }
  }
  return rows;
}
export function filterRunVariables(
  rows: readonly RunVariable[],
  search: string,
): readonly RunVariable[] {
  const query = search.trim().toLocaleLowerCase();
  return query
    ? rows.filter((row) =>
        `${row.name}\n${row.source}\n${row.kind}\n${JSON.stringify(row.value)}`
          .toLocaleLowerCase()
          .includes(query),
      )
    : rows;
}
