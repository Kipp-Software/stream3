import * as Schema from "effect/Schema";
import {
  AutomationRuntimeFieldsSchema,
  AutomationValueSchema,
} from "./automation";
import { AutomationPreviewFixtureSchema } from "./automation-preview";
const id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100));
const revision = Schema.Number.check(
  Schema.isInt(),
  Schema.isGreaterThanOrEqualTo(0),
);
export const AutomationScenarioExpectationSchema = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("completion"),
    outcome: Schema.Literals(["completed", "failed"]),
  }),
  Schema.Struct({
    type: Schema.Literal("value"),
    field: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(201)),
    value: AutomationValueSchema,
  }),
]);
export const AutomationScenarioContentSchema = Schema.Struct({
  id,
  automationId: id,
  name: id,
  fields: AutomationRuntimeFieldsSchema,
  arguments: Schema.optional(AutomationRuntimeFieldsSchema),
  fixtures: Schema.Array(AutomationPreviewFixtureSchema).check(
    Schema.isMaxLength(64),
  ),
  seed: id,
  startedAt: Schema.Number.check(Schema.isFinite()),
  expectations: Schema.Array(AutomationScenarioExpectationSchema).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(64),
  ),
}).check(
  Schema.makeFilter(
    (v) =>
      new TextEncoder().encode(JSON.stringify(v)).byteLength <= 262144 ||
      "Scenario exceeds 256 KiB",
  ),
);
export const AutomationScenarioResultSchema = Schema.Struct({
  scenarioId: id,
  scenarioRevision: revision,
  actionRevision: revision,
  catalogHash: Schema.String,
  testedAt: Schema.Number,
  status: Schema.Literals(["passed", "failed", "stale"]),
  checks: Schema.Array(
    Schema.Struct({
      passed: Schema.Boolean,
      message: Schema.String.check(Schema.isMaxLength(2000)),
    }),
  ).check(Schema.isMaxLength(66)),
});
export const AutomationScenarioSchema = Schema.Struct({
  content: AutomationScenarioContentSchema,
  revision,
  bindings: Schema.Array(
    Schema.Struct({
      automationId: id,
      stepIndex: revision,
      hash: Schema.String,
    }),
  ).check(Schema.isMaxLength(64)),
  lastResult: Schema.optional(AutomationScenarioResultSchema),
});
export const AutomationScenarioListInputSchema = Schema.Struct({
  automationId: id,
});
export const AutomationScenarioListSchema = Schema.Struct({
  scenarios: Schema.Array(
    Schema.Struct({
      scenario: AutomationScenarioSchema,
      stale: Schema.Boolean,
    }),
  ).check(Schema.isMaxLength(16)),
});
export const AutomationScenarioSaveSchema = Schema.Struct({
  content: AutomationScenarioContentSchema,
  expectedRevision: revision,
  expectedActionRevision: revision,
});
export const AutomationScenarioSelectionSchema = Schema.Struct({
  id,
  expectedRevision: revision,
});
export type AutomationScenario = Schema.Schema.Type<
  typeof AutomationScenarioSchema
>;
export type AutomationScenarioContent = Schema.Schema.Type<
  typeof AutomationScenarioContentSchema
>;
export type AutomationScenarioResult = Schema.Schema.Type<
  typeof AutomationScenarioResultSchema
>;
