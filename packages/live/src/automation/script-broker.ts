import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { createHash } from "node:crypto";
import {
  decodeDeveloperRequest,
  permitsDeveloperOperation,
  unreachable,
  AutomationRuntimeFieldsSchema,
  AutomationOperationArgumentsSchema,
  type AutomationStep,
  type AutomationRun,
  type AutomationRuntimeFields,
  type AutomationPreparedPlan,
  type ScriptCall,
  type AutomationValue,
} from "@stream3/contracts";
import { workflow, type Workflow } from "@stream3/workflows";
import { RequestError } from "@stream3/workflows/errors";
import { developerOperationStep } from "../developer/operations.ts";
import { nextAutomationValue } from "./value-model.ts";
import type { AutomationValues } from "./values.ts";
import { categorizeAutomationFailure } from "./failure.ts";
import { mayHaveExternalEffect } from "./actions.ts";
type Script = Extract<AutomationStep, { type: "script" }>;
const requestSchema = Schema.Union([
  Schema.Struct({
    method: Schema.Literal("operations.invoke"),
    input: Schema.Struct({
      operation: Schema.String.check(Schema.isMaxLength(100)),
      input: AutomationOperationArgumentsSchema,
      connectionId: Schema.optional(
        Schema.String.check(Schema.isMaxLength(200)),
      ),
    }),
  }),
  Schema.Struct({
    method: Schema.Literals([
      "log",
      "variables.get",
      "variables.set",
      "variables.increment",
      "variables.commit",
      "variables.delete",
    ]),
    input: AutomationRuntimeFieldsSchema,
  }),
]);
function variableChange(
  method: Exclude<
    (typeof requestSchema.Type)["method"],
    "log" | "operations.invoke" | "variables.commit"
  >,
  value: AutomationValue | undefined,
) {
  switch (method) {
    case "variables.get":
      return undefined;
    case "variables.delete":
      return { type: "delete" } as const;
    case "variables.set":
      return { type: "set", value } as const;
    case "variables.increment":
      return { type: "increment", value } as const;
    default:
      return unreachable(method);
  }
}
/** Guest validation errors are recoverable broker failures, never runtime defects. */
const decodeCommand = (raw: unknown) => {
  try {
    return decodeDeveloperRequest(raw);
  } catch {
    throw new RequestError("Invalid script command input", 400);
  }
};
const decodeRequest = (raw: unknown) => {
  try {
    return Schema.decodeUnknownSync(requestSchema)(raw);
  } catch {
    throw new RequestError("Invalid script request", 400);
  }
};
/** Parent run owns the journal and invocation identity; no nested queue admission. */
export function scriptBroker(
  step: Script,
  run: AutomationRun,
  index: number,
  owners: {
    values: Pick<
      AutomationValues,
      "list" | "withMutation" | "batch" | "versioned"
    >;
    operation: (
      step: AutomationStep,
      identity: string,
      prepared: (
        plan: AutomationPreparedPlan,
        capacity: AutomationRuntimeFields,
      ) => Workflow<void>,
    ) => Workflow<AutomationRuntimeFields | void>;
    persist: (calls: ScriptCall[]) => Workflow<void>;
    reserve: (value: unknown) => void;
    preflight: (value: AutomationRuntimeFields) => void;
    current: Workflow<boolean>;
  },
) {
  const calls: ScriptCall[] = [];
  const simulated = new Map<string, AutomationValue>();
  return (raw: unknown, sequence: number) =>
    workflow(
      Effect.uninterruptible(
        Effect.gen(function* () {
          if (!(yield* owners.current))
            throw new RequestError("Script run cancelled", 409);
          const request = decodeRequest(raw);
          owners.reserve(raw);
          const call: { -readonly [K in keyof ScriptCall]: ScriptCall[K] } = {
            sequence,
            method: request.method,
            fingerprint: createHash("sha256")
              .update(JSON.stringify(raw))
              .digest("hex"),
            status: "pending",
          };
          calls.push(call);
          yield* owners.persist(calls);
          let externalDispatched = false;
          const work = workflow(
            Effect.gen(function* () {
              if (request.method === "log") {
                const message = request.input.message;
                if (typeof message !== "string" || message.length > 1000)
                  throw new RequestError(
                    "Log messages must be text under 1000 characters",
                    422,
                  );
                return { message };
              }
              if (request.method === "operations.invoke") {
                const decoded = decodeCommand({
                  version: 1,
                  id: "script",
                  method: "operations.invoke",
                  input: {
                    ...request.input,
                    requestId: "script",
                    expiresAt: 1,
                  },
                });
                if (decoded.method !== "operations.invoke")
                  throw new RequestError("Invalid operation");
                const input = decoded.input;
                if (
                  !permitsDeveloperOperation(
                    step.capabilities.operations,
                    input,
                  )
                )
                  throw new RequestError(
                    "Script operation is not granted",
                    403,
                  );
                const operation = developerOperationStep(input);
                externalDispatched =
                  !run.dryRun && mayHaveExternalEffect(operation);
                return (
                  (yield* owners.operation(
                    operation,
                    `${run.id}:${index}:script:${sequence}`,
                    (plan, capacity) =>
                      workflow(
                        Effect.gen(function* () {
                          if (!(yield* owners.current))
                            throw new RequestError(
                              "Script cancelled before dispatch",
                              409,
                            );
                          owners.reserve(plan);
                          owners.preflight(capacity);
                          call.prepared = Schema.decodeUnknownSync(
                            AutomationRuntimeFieldsSchema,
                          )(plan);
                          yield* owners.persist(calls);
                        }),
                      ),
                  )) ?? {}
                );
              }
              if (request.method === "variables.commit") {
                const changes = request.input.changes;
                if (
                  !Array.isArray(changes) ||
                  !changes.length ||
                  changes.length > 64
                )
                  throw new RequestError(
                    "Choose 1 to 64 saved viewer changes",
                    422,
                  );
                const seen = new Set<string>();
                const rows = changes.map((change) => {
                  if (
                    !change ||
                    typeof change !== "object" ||
                    Array.isArray(change)
                  )
                    throw new RequestError("Invalid viewer change", 422);
                  const { scope, key, value, revision } = change;
                  if (
                    typeof scope !== "string" ||
                    !scope.startsWith("viewer:") ||
                    typeof key !== "string" ||
                    !(
                      revision === null ||
                      (typeof revision === "string" &&
                        revision.length > 0 &&
                        revision.length <= 64)
                    )
                  )
                    throw new RequestError(
                      "Use a viewer key with an expected revision or null",
                      422,
                    );
                  if (
                    !step.capabilities.variables.some(
                      (rule) =>
                        rule.read &&
                        rule.write &&
                        rule.scope === scope &&
                        key.startsWith(rule.keyPrefix),
                    )
                  )
                    throw new RequestError(
                      "Script variable access is not granted",
                      403,
                    );
                  const id = JSON.stringify([scope, key]);
                  if (seen.has(id))
                    throw new RequestError("Duplicate viewer key", 422);
                  seen.add(id);
                  const decoded = decodeCommand({
                    version: 1,
                    id: "script",
                    method: "variables.mutate",
                    input: {
                      scope,
                      key,
                      requestId: "script",
                      expiresAt: 1,
                      change: { type: "set", value },
                    },
                  });
                  if (
                    decoded.method !== "variables.mutate" ||
                    decoded.input.change.type !== "set"
                  )
                    throw new RequestError("Invalid viewer value", 422);
                  return {
                    scope,
                    key,
                    id,
                    revision,
                    value: decoded.input.change.value,
                  };
                });
                if (run.dryRun) {
                  const conflicts = rows.flatMap((row, i) =>
                    simulated.has(row.id) || row.revision !== null ? [i] : [],
                  );
                  if (!conflicts.length)
                    for (const row of rows) simulated.set(row.id, row.value);
                  return {
                    applied: conflicts.length ? 0 : rows.length,
                    conflicts,
                  };
                }
                return yield* owners.values.batch(
                  (apply) =>
                    workflow(
                      Effect.gen(function* () {
                        if (!(yield* owners.current))
                          throw new RequestError(
                            "Script cancelled before import",
                            409,
                          );
                        const conflicts: number[] = [];
                        for (const [i, row] of rows.entries()) {
                          const current = yield* owners.values.versioned(
                            row.scope,
                            row.key,
                          );
                          if ((current?.mutationId ?? null) !== row.revision)
                            conflicts.push(i);
                        }
                        if (!conflicts.length)
                          for (const row of rows)
                            yield* apply(row.scope, row.key, () => row.value);
                        return {
                          applied: conflicts.length ? 0 : rows.length,
                          conflicts,
                        };
                      }),
                    ),
                  {
                    input: run.input,
                    automationId: run.automationId,
                    ancestry: run.ancestry,
                  },
                );
              }
              const requestedChange = variableChange(
                request.method,
                request.input.value,
              );
              const write = requestedChange !== undefined;
              const { scope, key } = request.input;
              if (typeof scope !== "string" || typeof key !== "string")
                throw new RequestError("Expected variable scope and key", 400);
              if (
                !step.capabilities.variables.some(
                  (rule) =>
                    (write ? rule.write : rule.read) &&
                    rule.scope === scope &&
                    key.startsWith(rule.keyPrefix),
                )
              )
                throw new RequestError(
                  "Script variable access is not granted",
                  403,
                );
              // Shared public boundary enforces exact scope/key and JSON bounds.
              const decoded = decodeCommand({
                version: 1,
                id: "script",
                method: write ? "variables.mutate" : "variables.get",
                input: write
                  ? {
                      scope,
                      key,
                      requestId: "script",
                      expiresAt: 1,
                      change: requestedChange,
                    }
                  : { scope, key },
              });
              const simulatedKey = JSON.stringify([scope, key]);
              if (!write) {
                const values = run.dryRun
                  ? undefined
                  : (yield* owners.values.list(scope)).values;
                const value = values
                  ? Object.hasOwn(values, key)
                    ? values[key]
                    : undefined
                  : simulated.get(simulatedKey);
                return { exists: value !== undefined, value: value ?? null };
              }
              if (decoded.method !== "variables.mutate")
                throw new RequestError("Invalid variable mutation");
              const change = decoded.input.change;
              const next = (
                previous: Parameters<typeof nextAutomationValue>[2],
              ) =>
                change.type === "delete"
                  ? undefined
                  : nextAutomationValue(change.type, change.value, previous);
              if (run.dryRun) {
                // Preview starts with an empty simulated scope; it never reads real globals/viewers.
                const value = next(simulated.get(simulatedKey));
                if (value === undefined) simulated.delete(simulatedKey);
                else simulated.set(simulatedKey, value);
              } else
                yield* owners.values.withMutation(
                  scope,
                  key,
                  next,
                  (mutation) =>
                    workflow(
                      Effect.gen(function* () {
                        if (!(yield* owners.current))
                          throw new RequestError(
                            "Script cancelled before variable mutation",
                            409,
                          );
                        return yield* mutation;
                      }),
                    ),
                  {
                    input: run.input,
                    automationId: run.automationId,
                    ancestry: run.ancestry,
                  },
                );
              return { ok: true };
            }),
          );
          return yield* work.pipe(
            Effect.matchEffect({
              onSuccess: (result) =>
                workflow(
                  Effect.gen(function* () {
                    // The owner has acknowledged success. A later trace/output failure
                    // must not leave this receipt pending or erase that acknowledgement.
                    call.status = "completed";
                    let retentionError: Error | undefined;
                    try {
                      owners.reserve(result);
                      // Variable values are never implicitly copied into durable receipts.
                      call.result = request.method.startsWith("variables.")
                        ? { acknowledged: true }
                        : Schema.decodeUnknownSync(
                            AutomationRuntimeFieldsSchema,
                          )(result);
                    } catch (error) {
                      retentionError = new RequestError(
                        "Call completed, but its result could not be retained: " +
                          (error instanceof Error
                            ? error.message
                            : String(error)),
                        409,
                      );
                      call.result = { acknowledged: true };
                      call.error = retentionError.message.slice(0, 2000);
                    }
                    yield* owners.persist(calls);
                    if (retentionError)
                      return yield* Effect.fail(retentionError);
                    return result;
                  }),
                ),
              onFailure: (error) =>
                workflow(
                  Effect.gen(function* () {
                    const failure = categorizeAutomationFailure(
                      error,
                      externalDispatched,
                    );
                    call.status =
                      failure.outcome === "unknown" ? "unknown" : "failed";
                    call.progress = failure.progress;
                    call.error = error.message.slice(0, 2000);
                    yield* owners.persist(calls);
                    return yield* Effect.fail(error);
                  }),
                ),
            }),
          );
        }),
      ),
    );
}
