import * as Schema from "effect/Schema";
import {
  eventEnvelopeSchema,
  type EventCatalog,
  type EventEnvelope,
  type EventEnvelopeMetadataSchema,
} from "./automation-event-contract";
import { AutomationRuntimeFieldsSchema } from "./automation-value";
import { AutomationInputSchema } from "./automation";

export type EventMetadata = typeof EventEnvelopeMetadataSchema.Type;
export type EventClient<C extends EventCatalog> = {
  on<K extends keyof C & string>(
    type: K,
    handler: (event: EventEnvelope<C, K>) => void | Promise<void>,
  ): () => void;
};
/** Shared by native events and explicitly registered integration/custom event schemas. */
export function createEventCodec<const Catalog extends EventCatalog>(
  catalog: Catalog,
) {
  type Id = keyof Catalog & string;
  const has = (id: string): id is Id => Object.hasOwn(catalog, id);
  const decode = (value: unknown): EventEnvelope<Catalog> => {
    const header = Schema.decodeUnknownSync(
      Schema.Struct({
        type: Schema.String,
        data: AutomationRuntimeFieldsSchema,
      }),
    )(value);
    if (!has(header.type))
      throw new Error(`Unknown automation event: ${String(header.type)}`);
    const definition = catalog[header.type];
    const decoded = Schema.decodeUnknownSync(
      eventEnvelopeSchema(header.type, definition),
    )(value);
    return decoded as EventEnvelope<Catalog>;
  };
  const project = <K extends Id>(
    id: K,
    data: Catalog[K]["payload"]["Type"],
    metadata: EventMetadata,
  ): EventEnvelope<Catalog, K> => {
    if (!has(id)) throw new Error(`Unknown automation event: ${String(id)}`);
    return decode({
      ...metadata,
      type: id,
      version: catalog[id].version,
      data,
    }) as EventEnvelope<Catalog, K>;
  };
  /** Trusted intake supplies actor identity; event data cannot promote itself to authority. */
  const toAutomationInput = (value: unknown, userId = "") => {
    const event = decode(value);
    return Schema.decodeUnknownSync(AutomationInputSchema)({
      id: event.id,
      type: catalog[event.type].inputKind ?? "event",
      source: event.source,
      event: catalog[event.type].event,
      userId,
      fields: event.data,
    });
  };
  return { has, decode, project, toAutomationInput };
}
