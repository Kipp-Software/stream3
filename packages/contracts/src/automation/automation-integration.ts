import type { AutomationPlacement } from "./automation-placement";
import {
  defineCatalog,
  namespaceCatalog,
  type CatalogInput,
  type CatalogOutput,
} from "./automation-catalog-core";
import type { defineEvent } from "./automation-event-contract";
import {
  defineSchemaEvent,
  type EventFieldDescriptor,
  type EventExampleContext,
  type EventPreset,
} from "./automation-event-fields";
import type * as Schema from "effect/Schema";
import type * as Effect from "effect/Effect";
import type { OperationPolicy } from "./automation-catalog-core";

type EventDefinition = Omit<
  ReturnType<typeof defineEvent>,
  "source" | "event"
> & {
  example?: unknown;
  exampleFor?: (context: EventExampleContext) => unknown;
  presets?: readonly EventPreset[];
} & (
    | { label: string; placement: AutomationPlacement }
    | { label?: undefined; placement?: AutomationPlacement }
  );
type OperationDefinition = {
  input: Schema.Top;
  output: Schema.Top;
  policy: OperationPolicy;
};
/** The integration owns its namespace. The same definitions compose into host and SDK catalogs. */
export function defineIntegration<
  const Id extends string,
  const Events extends Record<string, EventDefinition>,
  const Operations extends Record<string, OperationDefinition>,
>(id: Id, definitions: { events: Events; operations: Operations }) {
  const events = Object.fromEntries(
    Object.entries(definitions.events).map(([event, definition]) => [
      `${id}:${event}`,
      {
        ...definition,
        ...defineSchemaEvent({
          ...definition,
          source: id,
          event,
          presets:
            definition.presets ??
            (definition.label
              ? [
                  {
                    key: `${id}:${event}`,
                    source: id,
                    event,
                    label: definition.label,
                    placement: definition.placement!,
                  },
                ]
              : []),
        }),
        version: definition.version,
        source: id,
        event,
      },
    ]),
  ) as unknown as {
    readonly [K in keyof Events & string as `${Id}:${K}`]: Events[K] & {
      readonly source: Id;
      readonly event: K;
      readonly fields: Record<string, EventFieldDescriptor>;
      readonly presets: readonly EventPreset[];
    };
  };
  return Object.freeze({
    id,
    events: defineCatalog(events),
    operations: defineCatalog(namespaceCatalog(id, definitions.operations)),
  });
}
/** A missing handler, wrong input, or wrong successful result is a compile-time error. */
export type OperationHandlers<
  Catalog extends Record<string, OperationDefinition>,
  Context,
  Error = never,
  Requirements = never,
> = {
  [K in keyof Catalog]: (
    input: CatalogInput<Catalog, K>,
    context: Context,
  ) => Effect.Effect<CatalogOutput<Catalog, K>, Error, Requirements>;
};
