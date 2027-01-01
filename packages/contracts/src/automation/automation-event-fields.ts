import type { AutomationDefinition, AutomationCondition } from "./automation";
import type { AST } from "effect/SchemaAST";
import * as Schema from "effect/Schema";
import {
  AutomationRuntimeTextSchema,
  AutomationValueSchema,
  type AutomationValue,
  type AutomationRuntimeFields,
} from "./automation-value";
import { defineEvent, type EventFieldKind } from "./automation-event-contract";
import type { ApiOutput } from "../infrastructure/protocol";
export type EventExampleContext = {
  trigger: Extract<AutomationDefinition["triggers"][number], { type: "event" }>;
  conditions: readonly AutomationCondition[];
};
const fieldSchemas = {
  string: AutomationRuntimeTextSchema,
  number: Schema.Number.check(Schema.isFinite()),
  boolean: Schema.Boolean,
  array: Schema.Array(AutomationValueSchema).check(Schema.isMaxLength(100)),
  object: Schema.Record(Schema.String, AutomationValueSchema),
};
/** Normalized provider fields can be absent; the schema preserves that in SDK types. */
export function eventField<const Kind extends EventFieldKind>(
  type: Kind,
  label: string,
  example?: AutomationValue,
) {
  return {
    type,
    label,
    example,
    optional: true as const,
    schema: Schema.optional(fieldSchemas[type]),
  };
}
type Field =
  | ReturnType<typeof eventField>
  | ReturnType<typeof nullableEventField>;
type Choice = ApiOutput<"/api/automations/catalog">["events"][number];
export type EventPreset = Omit<Choice, "fields"> & { availability?: "source" };
export function defineFieldEvent<
  const Fields extends Record<string, Field>,
>(definition: {
  source: string;
  event: string;
  visibility: "public" | "restricted";
  delivery: "durable" | "ephemeral";
  fields: Fields;
  example?: AutomationRuntimeFields;
  exampleFor?: (context: EventExampleContext) => AutomationRuntimeFields;
  presets: readonly EventPreset[];
}) {
  const schemas = Object.fromEntries(
    Object.entries(definition.fields).map(([name, field]) => [
      name,
      field.schema,
    ]),
  ) as { [K in keyof Fields]: Fields[K]["schema"] };
  return {
    ...defineEvent({
      ...definition,
      version: 1,
      payload: Schema.Struct(schemas),
    }),
    example: definition.example,
    exampleFor: definition.exampleFor,
    fields: definition.fields,
    presets: definition.presets,
  };
}

export function nullableEventField<const Kind extends EventFieldKind>(
  type: Kind,
  label: string,
  example?: AutomationValue,
) {
  return {
    ...eventField(type, label, example),
    schema: Schema.optional(Schema.NullOr(fieldSchemas[type])),
  };
}

/** Reuse an owner's normalized schema; field descriptions never define another decoder. */
export function defineSchemaEvent<
  const Payload extends Schema.Top & {
    readonly DecodingServices: never;
  },
>(definition: {
  source: string;
  event: string;
  visibility: "public" | "restricted";
  delivery: "durable" | "ephemeral";
  payload: Payload;
  example?: Payload["Type"];
  exampleFor?: (context: EventExampleContext) => Payload["Type"];
  labels?: Readonly<Record<string, string>>;
  presets: readonly EventPreset[];
}) {
  const example = (definition.example ?? {}) as Record<string, AutomationValue>;
  const kinds = new Map<string, EventFieldKind>();
  const required = new Map<string, number>();
  let members = 0;
  const kind = (ast: AST): EventFieldKind | undefined => {
    switch (ast._tag) {
      case "String":
        return "string";
      case "Number":
        return "number";
      case "Boolean":
        return "boolean";
      case "Literal":
        return typeof ast.literal === "string"
          ? "string"
          : typeof ast.literal === "number"
            ? "number"
            : typeof ast.literal === "boolean"
              ? "boolean"
              : undefined;
      case "Arrays":
        return "array";
      case "Objects":
        return "object";
      case "Union":
        return ast.types.map(kind).find((value) => value !== undefined);
      default:
        return undefined;
    }
  };
  const visit = (ast: AST) => {
    if (ast._tag === "Union") for (const member of ast.types) visit(member);
    if (ast._tag === "Objects") {
      members++;
      for (const field of ast.propertySignatures) {
        if (typeof field.name !== "string") continue;
        const value = example[field.name];
        // Declarations own their decoder. Examples only describe their UI value kind.
        const type =
          kind(field.type) ??
          kinds.get(field.name) ??
          (Array.isArray(value)
            ? "array"
            : value !== null && typeof value === "object"
              ? "object"
              : typeof value === "boolean"
                ? "boolean"
                : typeof value === "number"
                  ? "number"
                  : "string");
        kinds.set(field.name, type);
        if (!field.type.context?.isOptional)
          required.set(field.name, (required.get(field.name) ?? 0) + 1);
      }
    }
  };
  visit(definition.payload.ast);
  const fields = Object.fromEntries(
    [...kinds].map(([name, type]) => [
      name,
      {
        type,
        label: definition.labels?.[name] ?? name,
        optional: (required.get(name) ?? 0) !== members,
        ...(example[name] === undefined ? {} : { example: example[name] }),
      },
    ]),
  );
  return {
    ...defineEvent({ ...definition, version: 1 }),
    example: definition.example,
    exampleFor: definition.exampleFor,
    fields,
    presets: definition.presets,
  };
}

export type EventFieldDescriptor = {
  type: EventFieldKind;
  label: string;
  optional: boolean;
  example?: AutomationValue;
};

/** Fields supplied by activity intake for every audience event, including verified actor aliases. */
const activityInputFields = {
  name: eventField("string", "Name"),
  platform: eventField("string", "Platform"),
  message: eventField("string", "Message"),
  amount: nullableEventField("number", "Amount"),
  currency: eventField("string", "Currency"),
  quantity: nullableEventField("number", "Quantity"),
  detail: eventField("string", "Event description"),
  providerType: eventField("string", "Provider event"),
  rewardId: eventField("string", "Reward ID"),
  status: eventField("string", "Status"),
  userId: eventField("string", "User ID"),
  user_id: eventField("string", "User ID"),
  channel_id: eventField("string", "Channel ID"),
  resource_id: eventField("string", "Resource ID"),
  redemption_id: eventField("string", "Redemption ID"),
};
/** A public projection must not discard the common fields emitted by activityInput. */
export function defineActivityEvent<const Fields extends Record<string, Field>>(
  definition: Parameters<typeof defineFieldEvent<Fields>>[0],
) {
  return defineFieldEvent({
    ...definition,
    fields: { ...activityInputFields, ...definition.fields },
  });
}
