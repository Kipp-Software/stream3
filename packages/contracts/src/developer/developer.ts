import { validDeveloperOperationPermission } from "./developer-permissions";
import { DeveloperAutomationEventGrantSchema } from "./developer-events";
import { CompanionBindingSchema, CompanionStatusSchema } from "./companion";
import * as Schema from "effect/Schema";
import {
  AutomationValueSchema,
  AutomationOperationArgumentsSchema,
  AutomationRuntimeFieldsSchema,
} from "../automation/automation-value";
import {
  developerOperationIds,
  type DeveloperRequest,
} from "./developer-types";
const id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100));
const time = Schema.Number.check(
  Schema.isInt(),
  Schema.isGreaterThanOrEqualTo(0),
);
export const DeveloperTransportSchema = Schema.Literals([
  "http",
  "websocket",
  "udp",
]);
export const DeveloperConfigurationSchema = Schema.Struct({
  enabled: Schema.Boolean,
  port: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 0, maximum: 65535 }),
  ),
  udpPort: Schema.NullOr(
    Schema.Number.check(
      Schema.isInt(),
      Schema.isBetween({ minimum: 0, maximum: 65535 }),
    ),
  ),
});
export type DeveloperConfiguration = Schema.Schema.Type<
  typeof DeveloperConfigurationSchema
>;
export const DeveloperEventTypeSchema = Schema.Literals([
  "catalog.changed",
  "action.lifecycle",
  "schedule.fired",
  "step.lifecycle",
  "variable.changed",
  "automation.event",
]);
const scope = Schema.String.check(
  Schema.isPattern(
    /^(?:temporary:)?(?:global|viewer:(?:twitch|youtube|kick|joysticktv):[^:]{1,200})$/,
  ),
);
const key = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(60),
  Schema.isPattern(/^[a-z0-9_]+$/),
);
const variableRule = {
  scope,
  keyPrefix: Schema.String.check(
    Schema.isMaxLength(60),
    Schema.isPattern(/^[a-z0-9_]*$/),
  ),
};
export const DeveloperAccessSchema = Schema.Struct({
  events: Schema.optional(
    Schema.Array(DeveloperAutomationEventGrantSchema).check(
      Schema.isMaxLength(576),
    ),
  ),
  variables: Schema.Array(
    Schema.Struct({
      ...variableRule,
      read: Schema.Boolean,
      write: Schema.Boolean,
    }),
  ).check(Schema.isMaxLength(64)),
  operations: Schema.Array(
    Schema.Struct({
      id: Schema.Literals(developerOperationIds),
      connectionId: Schema.optional(id),
      inputs: Schema.optional(AutomationRuntimeFieldsSchema),
    }).check(
      Schema.makeFilter(
        (rule) =>
          validDeveloperOperationPermission(rule) ||
          "Choose an exact connection where required and 1 to 16 valid input limits",
      ),
    ),
  ).check(Schema.isMaxLength(1024)),
});
export const DeveloperEventGrantsSchema = Schema.Struct({
  scheduleActionIds: Schema.optional(
    Schema.Array(id).check(Schema.isMaxLength(100)),
  ),
  stepActionIds: Schema.optional(
    Schema.Array(id).check(Schema.isMaxLength(100)),
  ),
  catalogIds: Schema.optional(
    Schema.Array(id).check(Schema.isMaxLength(100), Schema.isUnique()),
  ),
  actionIds: Schema.Array(id).check(Schema.isMaxLength(100)),
  variables: Schema.Array(Schema.Struct(variableRule)).check(
    Schema.isMaxLength(64),
  ),
  automation: Schema.optional(
    Schema.Array(DeveloperAutomationEventGrantSchema).check(
      Schema.isMaxLength(576),
    ),
  ),
});
export const DeveloperGrantInputSchema = Schema.Struct({
  name: id,
  actionIds: Schema.Array(id).check(Schema.isMaxLength(100)),
  transport: DeveloperTransportSchema,
  expiresAt: time,
  events: Schema.optional(DeveloperEventGrantsSchema),
  access: Schema.optional(DeveloperAccessSchema),
  companion: Schema.optional(CompanionBindingSchema),
});
export const DeveloperGrantSchema = Schema.Struct({
  ...DeveloperGrantInputSchema.fields,
  events: DeveloperEventGrantsSchema,
  access: DeveloperAccessSchema,
  id,
  createdAt: time,
  companionStatus: Schema.optional(CompanionStatusSchema),
});
export const DeveloperRequestSchema = Schema.Union([
  Schema.Struct({
    version: Schema.Literal(1),
    id,
    method: Schema.Literal("connections.snapshot"),
    input: Schema.Struct({}),
  }),
  Schema.Struct({
    version: Schema.Literal(1),
    id,
    method: Schema.Literal("streams.snapshot"),
    input: Schema.Struct({}),
  }),
  Schema.Struct({
    version: Schema.Literal(1),
    id,
    method: Schema.Literal("companion.status"),
    input: Schema.Struct({}),
  }),
  Schema.Struct({
    version: Schema.Literal(1),
    id,
    method: Schema.Literal("companion.next"),
    input: Schema.Struct({}),
  }),
  Schema.Struct({
    version: Schema.Literal(1),
    id,
    method: Schema.Literal("companion.ack"),
    input: Schema.Struct({ id, lease: id }),
  }),
  Schema.Struct({
    version: Schema.Literal(1),
    id,
    method: Schema.Literal("variables.readVersion"),
    input: Schema.Struct({ scope, key, eventId: id }),
  }),
  Schema.Struct({
    version: Schema.Literal(1),
    id,
    method: Schema.Literal("variables.list"),
    input: Schema.Struct({ scope }),
  }),
  Schema.Struct({
    version: Schema.Literal(1),
    id,
    method: Schema.Literal("variables.get"),
    input: Schema.Struct({ scope, key }),
  }),
  Schema.Struct({
    version: Schema.Literal(1),
    id,
    method: Schema.Literal("variables.mutate"),
    input: Schema.Struct({
      scope,
      key,
      requestId: id,
      expiresAt: time,
      change: Schema.Union([
        Schema.Struct({
          type: Schema.Literal("set"),
          value: AutomationValueSchema,
        }),
        Schema.Struct({ type: Schema.Literal("delete") }),
        Schema.Struct({
          type: Schema.Literal("increment"),
          value: Schema.Number.check(Schema.isFinite()),
        }),
      ]),
      expected: Schema.optional(
        Schema.Union([
          Schema.Struct({ exists: Schema.Literal(false) }),
          Schema.Struct({
            exists: Schema.Literal(true),
            value: AutomationValueSchema,
          }),
        ]),
      ),
    }),
  }),
  Schema.Struct({
    version: Schema.Literal(1),
    id,
    method: Schema.Literal("operations.describe"),
    input: Schema.Struct({ operation: Schema.Literals(developerOperationIds) }),
  }),
  Schema.Struct({
    version: Schema.Literal(1),
    id,
    method: Schema.Literal("operations.list"),
    input: Schema.Struct({}),
  }),
  Schema.Struct({
    version: Schema.Literal(1),
    id,
    method: Schema.Literal("operations.invoke"),
    input: Schema.Struct({
      operation: Schema.Literals(developerOperationIds),
      input: AutomationOperationArgumentsSchema,
      connectionId: Schema.optional(id),
      requestId: id,
      expiresAt: time,
    }),
  }),
  Schema.Struct({
    version: Schema.Literal(1),
    id,
    method: Schema.Literal("events.subscribe"),
    input: Schema.Struct({
      subscriptionId: id,
      types: Schema.Array(DeveloperEventTypeSchema).check(
        Schema.isMinLength(1),
        Schema.isMaxLength(6),
      ),
      cursor: Schema.optional(id),
    }),
  }),
  Schema.Struct({
    version: Schema.Literal(1),
    id,
    method: Schema.Literal("events.ack"),
    input: Schema.Struct({ subscriptionId: id, cursor: id }),
  }),
  Schema.Struct({
    version: Schema.Literal(1),
    id,
    method: Schema.Literal("events.unsubscribe"),
    input: Schema.Struct({ subscriptionId: id }),
  }),
  Schema.Struct({
    version: Schema.Literal(1),
    id,
    method: Schema.Literal("system.capabilities"),
    input: Schema.Struct({}),
  }),
  Schema.Struct({
    version: Schema.Literal(1),
    id,
    method: Schema.Literal("catalog.snapshot"),
    input: Schema.Struct({
      page: Schema.optional(
        Schema.Struct({
          offset: Schema.Int.check(
            Schema.isBetween({ minimum: 1, maximum: 99 }),
          ),
          revision: time,
        }),
      ),
    }),
  }),
  Schema.Struct({
    version: Schema.Literal(1),
    id,
    method: Schema.Literal("actions.list"),
    input: Schema.Struct({}),
  }),
  Schema.Struct({
    version: Schema.Literal(1),
    id,
    method: Schema.Literal("actions.run"),
    input: Schema.Struct({
      actionId: id,
      arguments: AutomationRuntimeFieldsSchema,
      requestId: id,
      expiresAt: time,
    }),
  }),
  Schema.Struct({
    version: Schema.Literal(1),
    id,
    method: Schema.Literal("requests.get"),
    input: Schema.Struct({ requestId: id }),
  }),
  Schema.Struct({
    version: Schema.Literal(1),
    id,
    method: Schema.Literal("runs.cancel"),
    input: Schema.Struct({ runId: id, requestId: id, expiresAt: time }),
  }),
  Schema.Struct({
    version: Schema.Literal(1),
    id,
    method: Schema.Literal("runs.get"),
    input: Schema.Struct({ runId: id }),
  }),
]);
export const decodeDeveloperRequest: (value: unknown) => DeveloperRequest =
  Schema.decodeUnknownSync(DeveloperRequestSchema);
