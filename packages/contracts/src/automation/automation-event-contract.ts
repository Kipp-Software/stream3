import * as Schema from "effect/Schema";
import { AutomationRuntimeFieldsSchema } from "./automation-value";

export function defineEvent<
  const Payload extends Schema.Top & { readonly DecodingServices: never },
  const Version extends number,
>(definition: {
  source: string;
  event: string;
  version: Version;
  payload: Payload;
  /** Exporting private events always requires an explicit subscription grant. */
  visibility: "public" | "restricted";
  delivery: "durable" | "ephemeral";
  /** Internal admission kind; provider and custom events default to event. */
  inputKind?: "event" | "manual" | "timer" | "chat";
}) {
  return Object.freeze(definition);
}
export type EventCatalog = Record<string, ReturnType<typeof defineEvent>>;
export type EventPayload<
  C extends EventCatalog,
  K extends keyof C,
> = C[K]["payload"]["Type"];
export type EventEnvelope<
  C extends EventCatalog,
  K extends keyof C = keyof C,
> = {
  [Id in K]: {
    type: Id;
    version: C[Id]["version"];
    id: string;
    source: string;
    accountId?: string;
    occurredAt: string;
    acceptedAt: string;
    correlationId?: string;
    causationId?: string;
    data: EventPayload<C, Id>;
  };
}[K];
const identity = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(1024),
);
const timestamp = Schema.String.check(
  Schema.isMaxLength(64),
  Schema.makeFilter((value) => Number.isFinite(Date.parse(value))),
);
export const EventEnvelopeMetadataSchema = Schema.Struct({
  id: identity,
  source: identity,
  accountId: Schema.optional(identity),
  occurredAt: timestamp,
  acceptedAt: timestamp,
  correlationId: Schema.optional(identity),
  causationId: Schema.optional(identity),
});
/** Transport-neutral codec. Delivery attempts have separate IDs; event IDs never change. */
export function eventEnvelopeSchema<
  const Id extends string,
  const Payload extends Schema.Top & { readonly DecodingServices: never },
>(id: Id, definition: { version: number; payload: Payload }) {
  return Schema.Struct({
    ...EventEnvelopeMetadataSchema.fields,
    type: Schema.Literal(id),
    version: Schema.Literal(definition.version),
    data: definition.payload,
  });
}
/** Dynamic, user-declared events remain bounded and cannot establish provider authority. */
export const CustomEventPayloadSchema = AutomationRuntimeFieldsSchema;

export type EventFieldKind =
  | "string"
  | "number"
  | "boolean"
  | "array"
  | "object";
