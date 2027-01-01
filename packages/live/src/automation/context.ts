import * as Schema from "effect/Schema";
import {
  AutomationRuntimeFieldsSchema,
  resolveActionArguments,
  type ActionArguments,
  AutomationValueSchema,
  automationRuntimeValue,
  type AutomationRuntimeFields,
  type AutomationValue,
  type AutomationContextSnapshot,
} from "@stream3/contracts";
import { RequestError } from "@stream3/workflows/errors";

const fieldLimit = 64;
const byteLimit = 262144;
type Frame = {
  locals: Map<string, AutomationValue>;
  args: AutomationRuntimeFields;
  results: Map<string, AutomationValue>;
  collections: Map<string, { values: AutomationValue[]; end: number }>;
};
const frame = (args: AutomationRuntimeFields = {}): Frame => ({
  locals: new Map(),
  args,
  results: new Map(),
  collections: new Map(),
});
const prefix = (
  scope: string,
  entries: Iterable<readonly [string, AutomationValue]>,
) =>
  Object.fromEntries(
    Array.from(entries, ([key, value]) => [`${scope}.${key}`, value]),
  );

/** Per-run factory: owns isolated call frames and one aggregate trace budget.
 * Maps keep user-authored keys such as __proto__ as data, never object setters. */
export function automationContext(
  snapshot?: AutomationContextSnapshot,
  args: AutomationRuntimeFields = {},
) {
  const frames = snapshot
    ? snapshot.frames.map((f) => ({
        locals: new Map(Object.entries(f.locals)),
        args: f.args,
        results: new Map(Object.entries(f.results)),
        collections: new Map(Object.entries(f.collections ?? {})),
      }))
    : [frame(args)];
  const simulated = new Map<string, AutomationValue>(
    Object.entries(snapshot?.simulated ?? {}),
  );
  const handlers = [...(snapshot?.handlers ?? [])];
  let failure = snapshot?.failure;
  let broadcastDependency = snapshot?.broadcastDependency;
  let traceBytes = snapshot?.traceBytes ?? 0;
  const current = () => frames[frames.length - 1];
  const reserveTrace = (data: unknown) => {
    const bytes = new TextEncoder().encode(JSON.stringify(data)).byteLength;
    if (traceBytes + bytes > byteLimit)
      throw new RequestError("Run context/trace output exceeds 256 KiB", 409);
    traceBytes += bytes;
  };
  const prepareCapture = (
    output: string | undefined,
    result: AutomationRuntimeFields | void,
    additionalTrace?: unknown,
  ) => {
    const checked = result
      ? Schema.decodeUnknownSync(AutomationRuntimeFieldsSchema)(result)
      : undefined;
    const bytes =
      (checked
        ? new TextEncoder().encode(JSON.stringify(checked)).byteLength
        : 0) +
      (additionalTrace === undefined
        ? 0
        : new TextEncoder().encode(JSON.stringify(additionalTrace)).byteLength);
    if (traceBytes + bytes > byteLimit)
      throw new RequestError("Run context/trace output exceeds 256 KiB", 409);
    const starts = output ? `${output}.` : undefined;
    if (starts) {
      const retained = [...current().results.keys()].filter(
        (key) => !key.startsWith(starts),
      );
      if (retained.length + Object.keys(checked ?? {}).length > fieldLimit)
        throw new RequestError(
          "Run result capacity reached (64 fields per scope)",
          409,
        );
    }
    return { checked, bytes, starts };
  };
  const preflightCapture = (
    output: string | undefined,
    result: AutomationRuntimeFields | void,
    additionalTrace?: unknown,
  ) => {
    prepareCapture(output, result, additionalTrace);
  };
  const capture = (
    output: string | undefined,
    result: AutomationRuntimeFields | void,
    additionalTrace?: unknown,
  ) => {
    const { checked, bytes, starts } = prepareCapture(
      output,
      result,
      additionalTrace,
    );
    traceBytes += bytes;
    if (starts) {
      const target = current().results;
      for (const key of target.keys())
        if (key.startsWith(starts)) target.delete(key);
      for (const [key, value] of Object.entries(checked ?? {}))
        target.set(`${starts}${key}`, value);
    }
    return checked;
  };
  return {
    get broadcastDependency() {
      return broadcastDependency;
    },
    dependOnBroadcast(id: string) {
      broadcastDependency = id;
    },
    snapshot: (): AutomationContextSnapshot => {
      const value = {
        frames: frames.map((f) => ({
          locals: Object.fromEntries(f.locals),
          args: f.args,
          results: Object.fromEntries(f.results),
          collections: Object.fromEntries(f.collections),
        })),
        simulated: Object.fromEntries(simulated),
        traceBytes,
        ...(broadcastDependency ? { broadcastDependency } : {}),
        handlers: [...handlers],
        ...(failure ? { failure } : {}),
      };
      if (
        new TextEncoder().encode(JSON.stringify(value)).byteLength > byteLimit
      )
        throw new RequestError("Completion wait context exceeds 256 KiB", 409);
      return value;
    },
    pushHandler: (handler: {
      start: number;
      end: number;
      failureTarget?: number;
      unknownTarget?: number;
    }) => {
      if (handlers.length >= 8)
        throw new RequestError("Too many active failure handlers", 409);
      handlers.push({ ...handler, frameDepth: frames.length });
    },
    popHandler: () => {
      handlers.pop();
    },
    pruneHandlers: (index: number) => {
      while (handlers.length && index >= handlers[handlers.length - 1].end)
        handlers.pop();
    },
    catchFailure: (outcome: {
      outcome: "failure" | "unknown";
      message: string;
    }): number | undefined => {
      while (handlers.length) {
        const handler = handlers.pop()!;
        const target =
          outcome.outcome === "failure"
            ? handler.failureTarget
            : handler.unknownTarget;
        if (target !== undefined) {
          frames.length = handler.frameDepth;
          failure = outcome;
          return target;
        }
      }
      return undefined;
    },
    result: () => Object.fromEntries(frames[0].locals),
    reserveTrace,
    preflightCapture,
    capture,
    fields: (
      input: AutomationRuntimeFields,
      stored: AutomationRuntimeFields,
      preview: AutomationRuntimeFields = {},
    ): AutomationRuntimeFields => ({
      ...Object.fromEntries(
        Object.entries(input).filter(
          ([key]) => !/^(?:obs|local|result|arg)\./.test(key),
        ),
      ),
      ...stored,
      ...preview,
      ...Object.fromEntries(simulated),
      ...(failure
        ? {
            "failure.outcome": failure.outcome,
            "failure.message": failure.message,
          }
        : {}),
      ...prefix("local", current().locals),
      ...prefix("arg", Object.entries(current().args)),
      ...prefix("result", current().results),
    }),
    enter: (
      args: AutomationRuntimeFields,
      fields: AutomationRuntimeFields,
      schema?: ActionArguments,
    ) => {
      const resolved = Object.fromEntries(
        Object.entries(args).map(([key, value]) => [
          key,
          automationRuntimeValue(value, fields),
        ]),
      );
      const normalized = resolveActionArguments(schema, resolved);
      reserveTrace(normalized);
      frames.push(frame(normalized));
    },
    exit: (output?: string) => {
      if (frames.length === 1)
        throw new RequestError("Invalid reusable action scope", 409);
      const child = frames.pop()!;
      return capture(output, Object.fromEntries(child.locals));
    },
    beginCollection: (
      id: string,
      value: AutomationValue,
      maxItems: number,
      end: number,
    ) => {
      if (!Array.isArray(value))
        throw new RequestError("For each requires an array", 422);
      Schema.decodeUnknownSync(AutomationValueSchema)(value);
      if (value.length > maxItems)
        throw new RequestError(
          `Collection has ${value.length} items; For each allows ${maxItems}`,
          422,
        );
      reserveTrace(value);
      current().collections.set(id, { values: value, end });
    },
    collectionItem: (id: string, index: number) => {
      const values = current().collections.get(id)?.values;
      if (!values)
        throw new RequestError("Collection scope is unavailable", 409);
      return index < values.length
        ? { type: "item" as const, value: values[index] }
        : { type: "end" as const };
    },
    pruneCollections: (index: number) => {
      for (const [id, collection] of current().collections)
        if (index > collection.end) current().collections.delete(id);
    },
    endCollection: (id: string) => {
      current().collections.delete(id);
    },
    local: (key: string) => current().locals.get(key),
    setLocal: (key: string, value: AutomationValue) => {
      Schema.decodeUnknownSync(AutomationValueSchema)(value);
      const target = current().locals;
      if (!target.has(key) && target.size >= fieldLimit)
        throw new RequestError(
          "Run context capacity reached (64 fields per scope)",
          409,
        );
      target.set(key, value);
    },
    simulate: (key: string, value: AutomationValue) =>
      simulated.set(key, value),
  };
}
