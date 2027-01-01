import { AutomationMutationProgressSchema } from "./automation-obs-visibility";
import * as Schema from "effect/Schema";
import { DeveloperAccessSchema } from "../developer/developer";
import {
  AutomationRuntimeFieldsSchema,
  AutomationRuntimeTextSchema,
  AutomationValueSchema,
  AutomationValueError,
  type AutomationRuntimeFields,
} from "./automation-value";
import { scriptLimits } from "./automation-script-limits";
export { scriptLimits };
const argument = <const K extends string, V extends Schema.Top>(
  type: K,
  value: V,
) =>
  Schema.Struct({
    type: Schema.Literal(type),
    required: Schema.optional(Schema.Boolean),
    default: Schema.optional(value),
  });
export const ActionArgumentsSchema = Schema.Record(
  Schema.String,
  Schema.Union([
    argument("string", AutomationRuntimeTextSchema),
    argument("number", Schema.Finite),
    argument("boolean", Schema.Boolean),
    argument("json", AutomationValueSchema),
  ]),
).check(
  Schema.makeFilter((fields) => {
    const names = Object.keys(fields);
    if (names.length > 64) return "Declare at most 64 action arguments";
    for (const name of names) {
      if (
        !/^[a-zA-Z_][a-zA-Z0-9_.-]{0,99}$/.test(name) ||
        Object.hasOwn(Object.prototype, name)
      )
        return "Invalid action argument name " + name;
      const field = fields[name];
      if (field.required && field.default !== undefined)
        return "Required argument " + name + " cannot have a default";
    }
    const defaults = Object.fromEntries(
      Object.entries(fields).flatMap(([name, field]) =>
        field.default === undefined ? [] : [[name, field.default]],
      ),
    );
    return (
      Schema.is(AutomationRuntimeFieldsSchema)(defaults) ||
      "Action defaults exceed Live limits"
    );
  }),
);
export type ActionArguments = typeof ActionArgumentsSchema.Type;
const validArguments = Schema.is(AutomationRuntimeFieldsSchema);
/** Normalize all caller inputs before admitting a run or entering a nested action. */
export function resolveActionArguments(
  schema: ActionArguments | undefined,
  values: AutomationRuntimeFields,
): AutomationRuntimeFields {
  if (!schema) return values;
  for (const key of Object.keys(values)) {
    if (!Object.hasOwn(schema, key))
      throw new AutomationValueError("Unknown action argument " + key);
  }
  const result: Record<string, AutomationRuntimeFields[string]> = {};
  for (const [key, field] of Object.entries(schema)) {
    const value = Object.hasOwn(values, key) ? values[key] : field.default;
    if (value === undefined) {
      if (field.required)
        throw new AutomationValueError(
          "Missing required action argument " + key,
        );
      continue;
    }
    if (field.type !== "json" && typeof value !== field.type)
      throw new AutomationValueError(
        "Action argument " + key + " must be " + field.type,
      );
    result[key] = value;
  }
  if (!validArguments(result))
    throw new AutomationValueError(
      "Invalid action arguments or arguments exceed Live limits",
    );
  return result;
}
export const ScriptCapabilitiesSchema = Schema.Struct({
  variables: DeveloperAccessSchema.fields.variables,
  operations: DeveloperAccessSchema.fields.operations,
});
export const ScriptArtifactSchema = Schema.Struct({
  version: Schema.Literal(1),
  code: Schema.String.check(Schema.isMaxLength(scriptLimits.artifact)),
  digest: Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/)),
});
export type ScriptArtifact = typeof ScriptArtifactSchema.Type;
export const ScriptCallSchema = Schema.Struct({
  sequence: Schema.Number,
  method: Schema.String,
  fingerprint: Schema.String,
  status: Schema.Literals(["pending", "completed", "failed", "unknown"]),
  result: Schema.optional(AutomationRuntimeFieldsSchema),
  prepared: Schema.optional(AutomationRuntimeFieldsSchema),
  progress: Schema.optional(AutomationMutationProgressSchema),
  error: Schema.optional(
    Schema.String.check(Schema.isMaxLength(scriptLimits.errorCharacters)),
  ),
});
export type ScriptCall = typeof ScriptCallSchema.Type;
export const scriptExample =
  'const count: number = 1;\nreturn { type: "continue", output: { count } };';

/** A stop need not produce output; continuing must supply the next step's result. */
export const ScriptResultSchema = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("continue"),
    output: AutomationRuntimeFieldsSchema,
  }),
  Schema.Struct({
    type: Schema.Literal("stop"),
    output: Schema.optional(AutomationRuntimeFieldsSchema),
  }),
]);
export type ScriptResult = typeof ScriptResultSchema.Type;
