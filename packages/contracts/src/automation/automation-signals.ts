import * as Schema from "effect/Schema";
import {
  defineCatalog,
  catalogSchema,
  bindCatalog,
} from "./automation-catalog-core";
import { AutomationRuntimeFieldsSchema } from "./automation-value";
/** Signals are a bounded FIFO mailbox, scoped by an explicit name/correlation pair. */
const text = Schema.String.check(Schema.isMaxLength(100));
export const AutomationSignalSchemas = defineCatalog({
  emit: Schema.Struct({
    type: Schema.Literal("emit"),
    name: text,
    correlation: text,
    fields: AutomationRuntimeFieldsSchema,
    queue: Schema.optional(Schema.Boolean),
    includeArguments: Schema.optional(Schema.Boolean),
  }),
  wait: Schema.Struct({
    type: Schema.Literal("wait"),
    name: text,
    correlation: text,
    timeoutMs: Schema.Number.check(
      Schema.isInt(),
      Schema.isBetween({ minimum: 1, maximum: 900000 }),
    ),
  }),
});
export const AutomationSignalSchema = catalogSchema(AutomationSignalSchemas);
export const signalActionCatalog = bindCatalog(AutomationSignalSchemas, {
  emit: {
    output: Schema.Struct({ delivered: Schema.Boolean }),
    policy: { effect: "local", retry: "never" },
  },
  wait: {
    output: AutomationRuntimeFieldsSchema,
    policy: { effect: "local", retry: "never" },
  },
});
