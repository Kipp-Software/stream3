import { defineCatalog, catalogSchema } from "./automation-catalog-core";
import {
  isAutomationValue,
  isAutomationRuntimeText,
  joinAutomationRuntimeText,
  isAutomationScalar,
  type AutomationValue,
} from "./automation-value";
import { unreachable } from "./commands";
import * as Schema from "effect/Schema";

// The iOS remote imports these contracts on Hermes. Only the executor
// needs Intl.Segmenter to evaluate a text calculation.
let segmenter: Intl.Segmenter | undefined;
function textSegments(text: string) {
  segmenter ??= new Intl.Segmenter("en", { granularity: "grapheme" });
  return segmenter.segment(text);
}
const operand = Schema.String.check(Schema.isMaxLength(2000));
const dateUnit = Schema.Literals(["seconds", "minutes", "hours", "days"]);
export const AutomationCalculationSchemas = defineCatalog({
  "json-parse": Schema.Struct({
    type: Schema.Literal("json-parse"),
    value: operand,
  }),
  "json-stringify": Schema.Struct({
    type: Schema.Literal("json-stringify"),
    value: operand,
  }),
  split: Schema.Struct({
    type: Schema.Literal("split"),
    value: operand,
    separator: operand,
  }),
  join: Schema.Struct({
    type: Schema.Literal("join"),
    value: operand,
    separator: operand,
  }),
  replace: Schema.Struct({
    type: Schema.Literal("replace"),
    value: operand,
    search: operand,
    replacement: operand,
    all: Schema.Boolean,
  }),
  item: Schema.Struct({
    type: Schema.Literal("item"),
    value: operand,
    key: operand,
  }),
  random: Schema.Struct({
    type: Schema.Literal("random"),
    minimum: operand,
    maximum: operand,
    integer: Schema.Boolean,
  }),
  "date-now": Schema.Struct({
    type: Schema.Literal("date-now"),
    format: Schema.Literals(["timestamp", "iso"]),
  }),
  "date-format": Schema.Struct({
    type: Schema.Literal("date-format"),
    value: operand,
    format: Schema.Literals(["iso", "date", "time", "timestamp", "local"]),
    timezone: Schema.optional(Schema.String.check(Schema.isMaxLength(100))),
  }),
  "date-add": Schema.Struct({
    type: Schema.Literal("date-add"),
    value: operand,
    amount: operand,
    unit: dateUnit,
  }),
  "date-difference": Schema.Struct({
    type: Schema.Literal("date-difference"),
    left: operand,
    right: operand,
    unit: dateUnit,
  }),
  arithmetic: Schema.Struct({
    type: Schema.Literal("arithmetic"),
    operator: Schema.Literals([
      "add",
      "subtract",
      "multiply",
      "divide",
      "modulo",
      "power",
    ]),
    left: operand,
    right: operand,
  }),
  text: Schema.Struct({
    type: Schema.Literal("text"),
    operator: Schema.Literals(["uppercase", "lowercase", "trim", "length"]),
    value: operand,
  }),
  "format-number": Schema.Struct({
    type: Schema.Literal("format-number"),
    value: operand,
    digits: Schema.Number.check(
      Schema.isInt(),
      Schema.isBetween({ minimum: 0, maximum: 12 }),
    ),
  }),
});
export const AutomationCalculationSchema = catalogSchema(
  AutomationCalculationSchemas,
);
export type AutomationCalculation = Schema.Schema.Type<
  typeof AutomationCalculationSchema
>;
export type CalculationResult =
  | { type: "success"; value: AutomationValue }
  | { type: "error"; message: string };

const dateUnits = {
  seconds: 1000,
  minutes: 60000,
  hours: 3600000,
  days: 86400000,
};
/** Only epoch milliseconds and explicit ISO-8601 timestamps; never machine-local date parsing. */
function dateValue(value: AutomationValue): number | undefined {
  if (
    typeof value === "number" ||
    (typeof value === "string" && /^[+-]?\d+(?:\.\d+)?$/.test(value))
  ) {
    const time = Number(value);
    return Number.isFinite(time) && Math.abs(time) <= 8640000000000000
      ? Math.trunc(time)
      : undefined;
  }
  if (typeof value !== "string") return undefined;
  const parts =
    /^([+-]\d{6}|\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:\d{2})$/.exec(
      value,
    );
  if (!parts) return undefined;
  const year = Number(parts[1]),
    month = Number(parts[2]),
    day = Number(parts[3]);
  const monthEnd = new Date(0);
  monthEnd.setUTCFullYear(year, month, 0);
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > monthEnd.getUTCDate() ||
    Number(parts[4]) > 23 ||
    Number(parts[5]) > 59 ||
    Number(parts[6]) > 59
  )
    return undefined;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : undefined;
}

/** A small total operation algebra: no code execution, implicit booleans or non-finite numbers. */
export function calculateAutomationValue(
  operation: AutomationCalculation,
  resolve: (value: string) => AutomationValue,
  execution?: { now: number; random: number },
): CalculationResult {
  const numeric = (text: string): number | undefined => {
    const value = resolve(text);
    if (
      typeof value !== "number" &&
      (typeof value !== "string" || !value.trim())
    )
      return undefined;
    const number = Number(value);
    return Number.isFinite(number) ? number : undefined;
  };
  const success = (value: AutomationValue): CalculationResult => ({
    type: "success",
    value,
  });
  const failure = (message: string): CalculationResult => ({
    type: "error",
    message,
  });
  const date = (text: string) => dateValue(resolve(text));
  const bounded = (value: unknown): CalculationResult =>
    isAutomationValue(value)
      ? success(value)
      : failure(
          "Value exceeds collection limits (depth 4, 100 items, 64 keys, 512 nodes, 64 KiB)",
        );
  const text = (operand: string): string | undefined => {
    const value = resolve(operand);
    return typeof value === "string" ? value : undefined;
  };
  switch (operation.type) {
    case "json-parse": {
      const source = text(operation.value);
      if (source === undefined) return failure("JSON parsing needs text");
      try {
        return bounded(JSON.parse(source));
      } catch {
        return failure("Enter valid JSON");
      }
    }
    case "json-stringify": {
      const serialized = JSON.stringify(resolve(operation.value));
      return isAutomationRuntimeText(serialized)
        ? success(serialized)
        : failure("JSON text exceeds 10,000 Unicode characters");
    }
    case "split": {
      const value = text(operation.value),
        separator = text(operation.separator);
      if (value === undefined || separator === undefined)
        return failure("Split needs text and a text separator");
      return bounded(
        separator
          ? value.split(separator)
          : Array.from(textSegments(value), (segment) => segment.segment),
      );
    }
    case "join": {
      const value = resolve(operation.value),
        separator = text(operation.separator);
      if (
        !Array.isArray(value) ||
        !value.every(isAutomationScalar) ||
        separator === undefined
      )
        return failure("Join needs an array of scalars and a text separator");
      const items = value,
        delimiter = separator;
      try {
        return success(
          joinAutomationRuntimeText(
            (function* () {
              for (let index = 0; index < items.length; index++) {
                if (index) yield delimiter;
                yield String(items[index] ?? "");
              }
            })(),
          ),
        );
      } catch {
        return failure("Joined text exceeds 10,000 Unicode characters");
      }
    }
    case "replace": {
      const value = text(operation.value),
        search = text(operation.search),
        replacement = text(operation.replacement);
      if (
        value === undefined ||
        search === undefined ||
        replacement === undefined ||
        !search
      )
        return failure("Replace needs text and a non-empty literal search");
      const source = value,
        needle = search,
        substitution = replacement;
      try {
        return success(
          joinAutomationRuntimeText(
            (function* () {
              let position = 0;
              while (true) {
                const next = source.indexOf(needle, position);
                if (next < 0) break;
                yield source.slice(position, next);
                yield substitution;
                position = next + needle.length;
                if (!operation.all) break;
              }
              yield source.slice(position);
            })(),
          ),
        );
      } catch {
        return failure("Replaced text exceeds 10,000 Unicode characters");
      }
    }
    case "item": {
      const value = resolve(operation.value),
        key = text(operation.key);
      if (!value || typeof value !== "object" || key === undefined)
        return failure("Item lookup needs a collection and a key");
      if (Array.isArray(value)) {
        if (!/^(0|[1-9][0-9]*)$/.test(key) || Number(key) >= value.length)
          return failure("Array index is out of range (indices start at zero)");
        return success(value[Number(key)]);
      }
      return Object.hasOwn(value, key)
        ? success(value[key])
        : failure("Object key was not found");
    }
    case "random": {
      if (!execution || !(execution.random >= 0 && execution.random < 1))
        return failure(
          "Random values are available during run preview or execution",
        );
      const minimum = numeric(operation.minimum),
        maximum = numeric(operation.maximum);
      if (minimum === undefined || maximum === undefined || minimum > maximum)
        return failure(
          "Random bounds need finite numbers with minimum no greater than maximum",
        );
      if (operation.integer) {
        const span = maximum - minimum + 1;
        if (
          !Number.isSafeInteger(minimum) ||
          !Number.isSafeInteger(maximum) ||
          !Number.isSafeInteger(span)
        )
          return failure(
            "Integer random bounds and their inclusive range must be safe integers",
          );
        return success(
          minimum + Math.min(span - 1, Math.floor(execution.random * span)),
        );
      }
      const result =
        minimum * (1 - execution.random) + maximum * execution.random;
      return Number.isFinite(result)
        ? success(result)
        : failure("Random result must be finite");
    }
    case "date-now": {
      const time = execution ? dateValue(execution.now) : undefined;
      if (time === undefined)
        return failure(
          "Run start time is available during run preview or execution",
        );
      return success(
        operation.format === "timestamp" ? time : new Date(time).toISOString(),
      );
    }
    case "date-format": {
      const time = date(operation.value);
      if (time === undefined)
        return failure(
          "Use epoch milliseconds or a valid ISO timestamp with timezone",
        );
      const iso = new Date(time).toISOString();
      if (operation.format === "local") {
        try {
          const parts = Object.fromEntries(
            new Intl.DateTimeFormat("en-CA", {
              timeZone: operation.timezone ?? "UTC",
              hourCycle: "h23",
              year: "numeric",
              month: "2-digit",
              day: "2-digit",
              hour: "2-digit",
              minute: "2-digit",
              second: "2-digit",
            })
              .formatToParts(time)
              .map(({ type, value }) => [type, value]),
          );
          return success(
            parts.year +
              "-" +
              parts.month +
              "-" +
              parts.day +
              "T" +
              parts.hour +
              ":" +
              parts.minute +
              ":" +
              parts.second,
          );
        } catch {
          return failure("Choose a valid IANA time zone");
        }
      }
      const formats = {
        timestamp: () => time,
        iso: () => iso,
        date: () => iso.split("T")[0],
        time: () => iso.split("T")[1],
      };
      return success(formats[operation.format]());
    }
    case "date-add": {
      const time = date(operation.value),
        amount = numeric(operation.amount);
      if (time === undefined || amount === undefined)
        return failure(
          "Date addition needs a valid timestamp and finite amount",
        );
      const result = dateValue(time + amount * dateUnits[operation.unit]);
      return result === undefined
        ? failure("Calculated date is outside the supported range")
        : success(new Date(result).toISOString());
    }
    case "date-difference": {
      const left = date(operation.left),
        right = date(operation.right);
      return left === undefined || right === undefined
        ? failure("Date difference needs two valid timestamps")
        : success((left - right) / dateUnits[operation.unit]);
    }
    case "text": {
      const resolved = resolve(operation.value);
      if (!isAutomationScalar(resolved))
        return failure(
          "Text operations need a scalar; use Join or JSON stringify for collections",
        );
      const text = String(resolved ?? "");
      const operations = {
        length: () => Array.from(textSegments(text)).length,
        trim: () => text.trim(),
        uppercase: () => text.toUpperCase(),
        lowercase: () => text.toLowerCase(),
      };
      const value = operations[operation.operator]();
      return typeof value === "string" && !isAutomationRuntimeText(value)
        ? {
            type: "error",
            message: "Calculated text exceeds 10,000 Unicode characters",
          }
        : { type: "success", value };
    }
    case "format-number": {
      const value = numeric(operation.value);
      return value === undefined
        ? { type: "error", message: "Number formatting needs a finite number" }
        : { type: "success", value: value.toFixed(operation.digits) };
    }
    case "arithmetic": {
      const left = numeric(operation.left),
        right = numeric(operation.right);
      if (left === undefined || right === undefined)
        return {
          type: "error",
          message: "Arithmetic needs two finite numbers",
        };
      const calculate = {
        add: () => left + right,
        subtract: () => left - right,
        multiply: () => left * right,
        divide: () => left / right,
        modulo: () => left % right,
        power: () => left ** right,
      };
      const value = calculate[operation.operator]();
      return Number.isFinite(value)
        ? { type: "success", value }
        : {
            type: "error",
            message:
              "Calculation must produce a finite number (check zero divisors and exponents)",
          };
    }
    default:
      return unreachable(operation);
  }
}

/** Draw is supplied by the execution boundary and must be in [0, 1). */
export function automationWeightedChoice(
  weights: readonly number[],
  draw: number,
): number {
  if (
    !weights.length ||
    !weights.every((weight) => Number.isFinite(weight) && weight > 0) ||
    !(draw >= 0 && draw < 1)
  )
    throw new Error("Invalid weighted selection");
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let remaining = draw * total;
  for (const [index, weight] of weights.entries()) {
    if (remaining < weight) return index;
    remaining -= weight;
  }
  return weights.length - 1;
}
