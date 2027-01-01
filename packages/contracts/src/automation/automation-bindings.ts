import * as Schema from "effect/Schema";
import { operationData } from "./automation-binding-fields";
import {
  AutomationValueError,
  type AutomationRuntimeFields,
} from "./automation-value";
export class AutomationReferenceError extends AutomationValueError {
  readonly _tag = "AutomationReferenceError";
}

/** Bind data, never the command variant, account, connection or scope that was reviewed. */
const targets = new Set([
  "positionX",
  "positionY",
  "rotation",
  "size",
  "timeInSeconds",
  "colorR",
  "colorG",
  "colorB",
  "colorA",
  "lightingMix",
  "expectedActive",
  "fadeTime",
  "meshTargets",
  "effectId",
  "boardId",
  "soundId",
  "previewHash",
  "expectedRevision",
  "expectedSelection",
  "stepId",
  "weight",
  "expectedVersion",
  "expectedDigest",
  "digest",
  "preview",
  "previewId",
  "amount",
  "delta",
  "seconds",
  "maxSeconds",
  "minutes",
  "duration",
  "durationMs",
  "offset",
  "limit",
  "page",
  "cursor",
  "after",
  "afterConflict",
  "rankUserId",
  "compareScore",
  "excludeUserIds",
  "userIds",
  "userId",
  "viewerId",
  "targetUserId",
  "broadcasterId",
  "rewardId",
  "videoId",
  "broadcastId",
  "categoryId",
  "itemId",
  "modelId",
  "hotkeyId",
  "layerId",
  "sceneId",
  "trackId",
  "voiceId",
  "expectedVoiceId",
  "expressionFile",
  "exactName",
  "volume",
  "active",
  "visible",
  "muted",
  "message",
  "text",
  "title",
  "description",
  "tags",
  "rows",
  "values",
  "value",
  "points",
  "score",
  "cutoff",
  "minimum",
  "maximum",
  "balance",
  "paymentId",
  "receiptId",
  "transactionId",
  "awardId",
  "requestId",
  "jobId",
  "snapshot",
  "key",
  "queue",
  "state",
  "triggerId",
  "actionId",
]);
export const StepBindingsSchema = Schema.Array(
  Schema.Struct({
    field: Schema.String.check(Schema.isMaxLength(100)),
    from: Schema.String.check(Schema.isMaxLength(320)),
    /** Omit a missing value only when explicitly requested. The resolved input still has to validate. */
    missing: Schema.optional(Schema.Literal("omit")),
  }),
).check(Schema.isMaxLength(16));
export type StepBinding = (typeof StepBindingsSchema.Type)[number];
type Target = {
  type: string;
  operation: { type: string };
  bindings?: readonly StepBinding[];
};
function signature(step: Target) {
  return operationData[step.type + "." + step.operation.type];
}
export function bindableFields(step: Target): readonly string[] {
  const operation = step.operation;
  return Object.keys(signature(step)?.input ?? {}).filter((key) => {
    // Layer content accepts templates. Other URLs may identify the connection itself.
    if (key === "url")
      return step.type === "core" && operation.type === "meld-browser";
    if (key === "mediaSource")
      return step.type === "core" && operation.type === "meld-media";
    if (key === "target.userId")
      return (
        "target" in operation &&
        typeof operation.target === "object" &&
        !!operation.target &&
        "type" in operation.target &&
        operation.target.type === "user"
      );
    if (key === "adjustment.seconds")
      return (
        "adjustment" in operation &&
        typeof operation.adjustment === "object" &&
        !!operation.adjustment &&
        "type" in operation.adjustment &&
        operation.adjustment.type === "add"
      );
    return targets.has(key);
  });
}
export function bindingInput(step: Target, field: string) {
  const type = signature(step)?.input?.[field] ?? "any";
  return { kind: type.replace(/\?$/, ""), optional: type.endsWith("?") };
}

const indexToken = /\[(?:0|[1-9]\d{0,4})\]/g;
export function bindingPattern(path: string) {
  return path.replace(indexToken, "[]");
}
export function bindingPaths(prior: readonly Source[]) {
  const aliases = new Map<string, string[]>();
  for (const step of prior) {
    const op = step.operation;
    if (!step.output) continue;
    const shape =
      op && typeof op === "object" && "type" in op
        ? operationData[step.type + "." + op.type]?.output
        : undefined;
    aliases.set(
      step.output,
      Object.keys(shape ?? {})
        .filter((key) => key.includes(".") || key.includes("[]"))
        .map(
          (key) => "result." + step.output + "." + key.replaceAll("[]", "[0]"),
        ),
    );
  }
  return Array.from(aliases.values()).flat();
}

type Source = {
  type: string;
  output?: string;
  key?: string;
  operation?: unknown;
  iteration?: string;
  item?: string;
  scope?: string;
};
export function validateBindings(
  step: Target,
  prior: readonly Source[],
): string | undefined {
  if (!step.bindings?.length) return;
  const fields = bindableFields(step);
  const seen = new Set<string>();
  for (const { field, from, missing } of step.bindings) {
    if (!fields.includes(field))
      return (
        "Choose a supported input for " +
        step.type +
        "." +
        step.operation.type +
        "."
      );
    if (seen.has(field)) return "Bind " + field + " only once.";
    seen.add(field);
    const input = bindingInput(step, field);
    if (missing === "omit" && !input.optional)
      return field + " is required and cannot be omitted.";
    const [prefix, alias, ...rest] = from.split(".");
    const property = bindingPattern(rest.join("."));
    const local = prefix === "local";
    const source = prior.findLast((s) =>
      local
        ? ((s.type === "calculate" ||
            (s.type === "value" && s.scope === "local")) &&
            s.key === alias) ||
          s.iteration === alias ||
          (s.type === "foreach" && s.item === alias)
        : s.output === alias,
    );
    if (
      !/^(?:local\.[A-Za-z0-9_]{1,100}|result\.[a-z][a-z0-9_]{0,59}\.[A-Za-z0-9_]{1,100}(?:\.[A-Za-z0-9_]{1,100}|\[(?:0|[1-9]\d{0,4})\]){0,3})$/.test(
        from,
      ) ||
      !source
    )
      return "Choose an earlier named result or local value for " + field + ".";
    if (
      local ||
      !source.operation ||
      typeof source.operation !== "object" ||
      !("type" in source.operation)
    ) {
      if (property.includes(".") || property.includes("[]"))
        return "Select a declared result field.";
      continue;
    }
    const output =
      operationData[source.type + "." + source.operation.type]?.output;
    if (!output) {
      if (property.includes(".") || property.includes("[]"))
        return "Select a declared result field.";
      continue;
    }
    if (!Object.hasOwn(output, property))
      return "The earlier step does not produce " + from + ".";
    const kind = output[property].replace(/\?$/, "");
    if (input.kind !== "any" && kind !== "any" && input.kind !== kind)
      return (
        field +
        " needs a " +
        input.kind +
        " value. " +
        from +
        " supplies a " +
        kind +
        "."
      );
  }
}

export function resolveBindings<T extends Target>(
  step: T,
  fields: AutomationRuntimeFields,
  template: (value: unknown) => unknown,
): T {
  if (!step.bindings?.length) return step;
  const allowed = bindableFields(step);
  // Resolve templates only for unbound inputs. Captured provider values are data.
  const bound = new Set(step.bindings.map((binding) => binding.field));
  const nested = new Set(
    step.bindings
      .filter((b) => b.field.includes("."))
      .map((b) => b.field.split(".")[0]),
  );
  const operation: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(step.operation)) {
    if (bound.has(key)) continue;
    if (nested.has(key) && typeof value === "object" && value !== null) {
      operation[key] = Object.fromEntries(
        Object.entries(value)
          .filter(([k]) => !bound.has(key + "." + k))
          .map(([k, v]) => [k, template(v)]),
      );
    } else operation[key] = template(value);
  }
  for (const { field, from, missing } of step.bindings) {
    if (!allowed.includes(field))
      throw new AutomationReferenceError("Unsupported result input " + field);
    const [parent, child] = field.split(".");
    const destination = child
      ? (operation[parent] as Record<string, unknown>)
      : operation;
    const key = child ?? parent;
    const value = bindingValue(fields, from);
    if (value == null) {
      if (missing === "omit") {
        delete destination[key];
        continue;
      }
      throw new AutomationReferenceError(
        "Required result " + from + " for " + field + " is missing",
      );
    }
    destination[key] = value;
  }
  return { ...step, operation };
}

// The runtime stores the first result property under a flat key. Descend only
// through own fields and numeric array indices, never re-interpolate the value.
function bindingValue(fields: AutomationRuntimeFields, from: string): unknown {
  const head =
    from.match(/^result\.[a-z][a-z0-9_]*\.[A-Za-z0-9_]+/)?.[0] ?? from;
  let value: unknown = Object.hasOwn(fields, head) ? fields[head] : undefined;
  for (const [, field, index] of from
    .slice(head.length)
    .matchAll(/\.([A-Za-z0-9_]+)|\[([0-9]+)\]/g)) {
    if (
      !value ||
      typeof value !== "object" ||
      Array.isArray(value) !== (index !== undefined)
    )
      return;
    const key = field ?? index;
    if (Object.hasOwn(Object.prototype, key) || !Object.hasOwn(value, key))
      return;
    value = (value as Record<string, unknown>)[key];
  }
  return value;
}
