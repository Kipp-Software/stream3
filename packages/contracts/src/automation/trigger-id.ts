import * as Schema from "effect/Schema";

/** Trigger and step IDs are scoped to an action. A Studio or plugin author can name a
 * trigger explicitly. Live assigns and persists IDs for anonymous definitions. */
export const TriggerIdSchema = Schema.String.check(
  Schema.makeFilter((id) => !Object.hasOwn(Object.prototype, id)),
  Schema.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,99}$/),
);
