import * as Schema from "effect/Schema";
import {
  AutomationValueSchema,
  type AutomationValue,
  AutomationRuntimeTextSchema,
} from "./automation-value";
import {
  AutomationCalculationSchemas,
  type AutomationCalculation,
} from "./automation-logic";
import { bindCatalog } from "./automation-catalog-core";
export const calculationActionCatalog = bindCatalog(
  AutomationCalculationSchemas,
  {
    "json-parse": {
      output: AutomationValueSchema,
      policy: { effect: "local", retry: "safe" },
      label: "Parse JSON",
      create: () => ({ type: "json-parse", value: "[]" }),
    },
    "json-stringify": {
      output: AutomationRuntimeTextSchema,
      policy: { effect: "local", retry: "safe" },
      label: "JSON to text",
      create: () => ({ type: "json-stringify", value: "{{local.items}}" }),
    },
    split: {
      output: Schema.Array(AutomationRuntimeTextSchema),
      policy: { effect: "local", retry: "safe" },
      label: "Split text",
      create: () => ({ type: "split", value: "", separator: "," }),
    },
    join: {
      output: AutomationRuntimeTextSchema,
      policy: { effect: "local", retry: "safe" },
      label: "Join list",
      create: () => ({
        type: "join",
        value: "{{local.items}}",
        separator: ", ",
      }),
    },
    replace: {
      output: AutomationRuntimeTextSchema,
      policy: { effect: "local", retry: "safe" },
      label: "Replace text",
      create: () => ({
        type: "replace",
        value: "",
        search: "",
        replacement: "",
        all: true,
      }),
    },
    item: {
      output: AutomationValueSchema,
      policy: { effect: "local", retry: "safe" },
      label: "Get list item or field",
      create: () => ({ type: "item", value: "{{local.items}}", key: "0" }),
    },
    arithmetic: {
      output: Schema.Number,
      policy: { effect: "local", retry: "safe" },
      label: "Arithmetic",
      create: () => ({
        type: "arithmetic",
        operator: "add",
        left: "0",
        right: "1",
      }),
    },
    text: {
      output: Schema.Union([AutomationRuntimeTextSchema, Schema.Number]),
      policy: { effect: "local", retry: "safe" },
      label: "Text",
      create: () => ({ type: "text", operator: "trim", value: "" }),
    },
    "format-number": {
      output: AutomationRuntimeTextSchema,
      policy: { effect: "local", retry: "safe" },
      label: "Format number",
      create: () => ({ type: "format-number", value: "0", digits: 2 }),
    },
    random: {
      output: Schema.Number,
      policy: { effect: "local", retry: "safe" },
      label: "Random number",
      create: () => ({
        type: "random",
        minimum: "1",
        maximum: "100",
        integer: true,
      }),
    },
    "date-now": {
      output: Schema.Union([Schema.String, Schema.Number]),
      policy: { effect: "local", retry: "safe" },
      label: "Current date and time",
      create: () => ({ type: "date-now", format: "iso" }),
    },
    "date-format": {
      output: Schema.Union([Schema.String, Schema.Number]),
      policy: { effect: "local", retry: "safe" },
      label: "Format date",
      create: () => ({
        type: "date-format",
        value: "{{timestamp}}",
        format: "iso",
      }),
    },
    "date-add": {
      output: Schema.String,
      policy: { effect: "local", retry: "safe" },
      label: "Add time",
      create: () => ({
        type: "date-add",
        value: "{{timestamp}}",
        amount: "1",
        unit: "hours",
      }),
    },
    "date-difference": {
      output: Schema.Number,
      policy: { effect: "local", retry: "safe" },
      label: "Time difference",
      create: () => ({
        type: "date-difference",
        left: "{{timestamp}}",
        right: "{{timestamp}}",
        unit: "seconds",
      }),
    },
  } satisfies {
    [K in AutomationCalculation["type"]]: {
      output: Schema.Top;
      policy: { effect: "local"; retry: "safe" };
      label: string;
      create: () => Extract<AutomationCalculation, { type: K }>;
    };
  },
);

/** Operands are references in authored steps and literal JSON at invocation boundaries. */
export const calculationOperandKeys = [
  "value",
  "left",
  "right",
  "minimum",
  "maximum",
  "separator",
  "search",
  "replacement",
  "key",
  "amount",
] as const;
export const calculationInvocationCatalog = Object.fromEntries(
  Object.entries(calculationActionCatalog).map(([id, entry]) => [
    id,
    {
      ...entry,
      input: Schema.Struct(
        Object.fromEntries(
          Object.entries(entry.input.fields).map(([key, schema]) => [
            key,
            (calculationOperandKeys as readonly string[]).includes(key)
              ? AutomationValueSchema
              : schema,
          ]),
        ),
      ),
    },
  ]),
) as unknown as {
  readonly [K in keyof typeof calculationActionCatalog]: {
    readonly input: Schema.Codec<{
      readonly [
        P in keyof (typeof calculationActionCatalog)[K]["input"]["Type"]
      ]: P extends (typeof calculationOperandKeys)[number]
        ? AutomationValue
        : (typeof calculationActionCatalog)[K]["input"]["Type"][P];
    }>;
    readonly output: (typeof calculationActionCatalog)[K]["output"];
    readonly policy: (typeof calculationActionCatalog)[K]["policy"];
  };
};
