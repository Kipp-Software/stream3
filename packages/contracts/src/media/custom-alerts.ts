import * as Schema from "effect/Schema";
import {
  parseMetricSampleStructure,
  customMetricValues,
} from "../integrations/custom-metrics";
import {
  isAutomationValue,
  type AutomationValue,
} from "../automation/automation-value";
import {
  customActivityTypes,
  alertProjectionFieldTypes,
  type AlertProjection,
} from "./alert-projection";
import type { Activity } from "./alerts";
import type { MetricValue, SourceConfig } from "../integrations/metrics";

const structuredName = Schema.String.check(
  Schema.isPattern(/^[a-z][a-z0-9_]{0,39}$/),
);
export const StructuredEventFieldsSchema = Schema.Record(
  structuredName,
  Schema.declare(
    (
      value: unknown,
    ): value is AutomationValue[] | { [key: string]: AutomationValue } =>
      value !== null && typeof value === "object" && isAutomationValue(value),
  ),
).check(
  Schema.makeFilter(
    (value) =>
      Object.keys(value).length <= 8 &&
      new TextEncoder().encode(JSON.stringify(value)).byteLength <= 65536,
  ),
);
const structuredDefinitions = Schema.Record(
  structuredName,
  Schema.Literals(["array", "object"]),
).check(Schema.makeFilter((value) => Object.keys(value).length <= 8));
const reservedFields = [
  "name",
  "platform",
  "detail",
  "tier",
  "level",
  "quantity",
  "unit",
  "amount",
  "currency",
  "months",
  "streak_months",
  "cumulative_gifts",
  "message",
  "anonymous",
  "userId",
  "user_id",
  "channel_id",
  "resource_id",
  "redemption_id",
  "reward_id",
  "status",
  "providerType",
  "rewardId",
];
// Public webhook events expose only an explicitly selected subset of the
// normalized presentation. Free text, raw samples and identity stay local.
export const webhookShareFields = [
  "amount",
  "currency",
  "quantity",
  "months",
  "anonymous",
] as const;
const webhookShare = Schema.Array(Schema.Literals(webhookShareFields)).check(
  Schema.isBetweenLength(1, webhookShareFields.length),
  Schema.isUnique(),
);
export const CustomEventDefinitionSchema = Schema.Struct({
  type: Schema.String,
  label: Schema.String,
  sample: Schema.String,
  mapping: Schema.Record(Schema.String, Schema.String),
  intake: Schema.optional(Schema.Literals(["activity", "chat"])),
  chatDisplay: Schema.optional(Schema.Literals(["message", "notice"])),
  activityType: Schema.optional(Schema.Literals(customActivityTypes)),
  structuredFields: Schema.optional(structuredDefinitions),
  share: Schema.optional(webhookShare),
});
export type CustomEventDefinition = Schema.Schema.Type<
  typeof CustomEventDefinitionSchema
>;
const { reward_id, ...presentationTypes } = alertProjectionFieldTypes;
const mappedTypes = { ...presentationTypes, rewardId: reward_id } as const;
export function customAlertProjection(
  definition: CustomEventDefinition,
): AlertProjection {
  return {
    type: definition.activityType ?? "custom",
    canonicalFields: [
      ...new Set([
        "name",
        "detail",
        ...Object.keys(definition.mapping).map((key) =>
          key === "rewardId" ? "reward_id" : key,
        ),
      ]),
    ] as AlertProjection["canonicalFields"],
  };
}
export function validateCustomEvents(
  definitions: readonly CustomEventDefinition[],
): void {
  if (definitions.length > 32)
    throw new Error("Use at most 32 event types per source");
  const types = new Set<string>();
  for (const definition of definitions) {
    if (
      !/^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*$/.test(definition.type) ||
      definition.type.length > 120 ||
      types.has(definition.type)
    )
      throw new Error(
        "Event types must be unique dotted names, such as merch.order",
      );
    types.add(definition.type);
    if (definition.intake === "chat" && !definition.mapping.message)
      throw new Error("Map a message field for chat intake");
    if (!definition.label.trim() || definition.label.length > 120)
      throw new Error("Enter an event label up to 120 characters");
    if (definition.activityType !== undefined)
      Schema.decodeUnknownSync(Schema.Literals(customActivityTypes))(
        definition.activityType,
      );
    const { fields, roots } = parseMetricSampleStructure(definition.sample);
    if (definition.structuredFields) {
      Schema.decodeUnknownSync(structuredDefinitions)(
        definition.structuredFields,
      );
      for (const key of Object.keys(definition.structuredFields))
        if (reservedFields.includes(key) || roots.includes(key))
          throw new Error(
            `Structured field ${key} overlaps a scalar or canonical field`,
          );
      if (
        new Set([
          ...reservedFields,
          ...fields.map((field) => field.key),
          ...Object.keys(definition.structuredFields),
        ]).size > 64
      )
        throw new Error(
          "Structured event definitions must fit 64 input fields including canonical fields",
        );
    }
    for (const [target, key] of Object.entries(definition.mapping)) {
      if (
        !Object.hasOwn(mappedTypes, target) ||
        fields.find((field) => field.key === key)?.type !==
          mappedTypes[target as keyof typeof mappedTypes]
      )
        throw new Error(
          `Invalid ${target} mapping: choose a matching payload field`,
        );
    }
    if (!definition.mapping.name) throw new Error("Map a text field to Name");
    if (definition.share) {
      if (definition.intake === "chat")
        throw new Error("Chat-only events cannot be shared as webhooks.");
      if (
        !Schema.is(webhookShare)(definition.share) ||
        definition.share.some((key) => !definition.mapping[key])
      )
        throw new Error("Select only mapped webhook fields to share.");
    }
    if (definition.activityType === "gift" && !definition.mapping.quantity)
      throw new Error("Gift events require a Quantity mapping");
    if (
      Boolean(definition.mapping.amount) !==
      Boolean(definition.mapping.currency)
    )
      throw new Error("Map amount and currency together");
  }
}
export function normalizeCustomActivity(
  source: SourceConfig,
  type: string,
  payload: unknown,
): Partial<Activity> | undefined {
  const definition = source.eventDefinitions?.find(
    (item) => item.type === type,
  );
  if (!definition) return undefined;
  const fields = customMetricValues({ sample: definition.sample }, payload);
  const mapped: Record<string, MetricValue> = {};
  for (const [target, key] of Object.entries(definition.mapping))
    if (fields[key] !== null) mapped[target] = fields[key];
  if (
    definition.intake === "chat" &&
    (typeof mapped.message !== "string" || !mapped.message.trim())
  )
    throw new Error("Chat messages require nonempty mapped message text");
  if (typeof mapped.name !== "string" || !mapped.name.trim())
    throw new Error("Custom events require the mapped name field");
  if (
    mapped.amount !== undefined &&
    (typeof mapped.amount !== "number" ||
      !Number.isFinite(mapped.amount) ||
      mapped.amount <= 0 ||
      !/^[A-Z]{3}$/.test(String(mapped.currency ?? "")))
  )
    throw new Error(
      "Custom money alerts require a positive amount and ISO currency",
    );
  if (mapped.currency !== undefined && mapped.amount === undefined)
    throw new Error("Currency requires an amount");
  for (const key of ["quantity", "months"])
    if (
      mapped[key] !== undefined &&
      (!Number.isSafeInteger(mapped[key]) || Number(mapped[key]) < 0)
    )
      throw new Error(`${key} requires a nonnegative whole number`);
  if (
    definition.activityType === "gift" &&
    (!Number.isSafeInteger(mapped.quantity) || Number(mapped.quantity) <= 0)
  )
    throw new Error("Gift events require a positive whole quantity");
  for (const [key, value] of Object.entries(fields))
    if (typeof value === "string" && value.length > 2000)
      throw new Error(
        `Event field ${key} exceeds 2,000 characters; switch legacy JSON fields to structured collections in the source editor`,
      );
  const structuredFields: Record<
    string,
    AutomationValue[] | { [key: string]: AutomationValue }
  > = {};
  for (const [key, kind] of Object.entries(definition.structuredFields ?? {})) {
    const value = (payload as Record<string, unknown>)[key];
    if (value == null) continue;
    if (
      (kind === "array"
        ? !Array.isArray(value)
        : typeof value !== "object" || Array.isArray(value)) ||
      !isAutomationValue(value)
    )
      throw new Error(`Invalid or oversized ${kind} at ${key}`);
    structuredFields[key] = value as
      | AutomationValue[]
      | { [key: string]: AutomationValue };
  }
  Schema.decodeUnknownSync(StructuredEventFieldsSchema)(structuredFields);
  return {
    ...mapped,
    type: definition.activityType ?? "custom",
    alertProjection: customAlertProjection(definition),
    detail: String(mapped.detail ?? definition.label),
    fields,
    ...(Object.keys(structuredFields).length ? { structuredFields } : {}),
  } as Partial<Activity>;
}
export const customEventMappingTypes = mappedTypes;
