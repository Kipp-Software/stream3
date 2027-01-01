import * as Schema from "effect/Schema";
import {
  AutomationRuntimeFieldsSchema,
  AutomationValueSchema,
  type AutomationDraftSchema,
  AutomationRunSchema,
  AutomationStepSourceSchema,
  type AutomationPlanStep,
} from "./automation";

const text = Schema.String.check(Schema.isMaxLength(2000));
const count = (max: number) =>
  Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 0, maximum: max }),
  );
/** Fixtures are explicit outcomes, never requests to a live adapter. */
export const AutomationPreviewOutcomeSchema = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("success"),
    fields: AutomationRuntimeFieldsSchema,
  }),
  Schema.Struct({ type: Schema.Literal("failure"), message: text }),
  Schema.Struct({ type: Schema.Literal("unknown"), message: text }),
]);
export type AutomationPreviewOutcome = Schema.Schema.Type<
  typeof AutomationPreviewOutcomeSchema
>;
export const AutomationPreviewFixtureSchema = Schema.Struct({
  automationId: Schema.String.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(100),
  ),
  stepIndex: count(63),
  outcome: AutomationPreviewOutcomeSchema,
});
export const AutomationDebugRequestSchema = Schema.Struct({
  id: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100)),
  expectedRevision: count(Number.MAX_SAFE_INTEGER),
  seed: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100)),
  startedAt: Schema.Number.check(Schema.isFinite()),
  limit: count(256),
  from: count(256),
  fields: AutomationRuntimeFieldsSchema,
  arguments: Schema.optional(AutomationRuntimeFieldsSchema),
  fixtures: Schema.Array(AutomationPreviewFixtureSchema).check(
    Schema.isMaxLength(64),
  ),
  breakpoints: Schema.Array(AutomationStepSourceSchema).check(
    Schema.isMaxLength(64),
  ),
  catalogHash: Schema.optional(Schema.String.check(Schema.isMaxLength(64))),
}).check(
  Schema.makeFilter(
    (v) =>
      new TextEncoder().encode(JSON.stringify(v)).byteLength <= 262144 ||
      "Preview input exceeds 256 KiB",
  ),
);
export type AutomationDebugRequest = Schema.Schema.Type<
  typeof AutomationDebugRequestSchema
>;
const common = {
  catalogHash: Schema.String,
  executed: count(256),
  fields: Schema.Record(
    Schema.String.check(Schema.isMaxLength(201)),
    AutomationValueSchema,
  ).check(
    Schema.makeFilter(
      (v) => Object.keys(v).length <= 512 || "Too many visible fields",
    ),
  ),
  run: AutomationRunSchema,
};
export const AutomationDebugResultSchema = Schema.Union([
  Schema.Struct({
    ...common,
    type: Schema.Literal("paused"),
    reason: Schema.Literals(["step", "breakpoint", "fixture"]),
    nextIndex: count(255),
    source: AutomationStepSourceSchema,
  }),
  Schema.Struct({ ...common, type: Schema.Literal("completed") }),
  Schema.Struct({ ...common, type: Schema.Literal("failed"), message: text }),
]);
export type AutomationDebugResult = Schema.Schema.Type<
  typeof AutomationDebugResultSchema
>;
export type AutomationDebugCatalog = readonly Schema.Schema.Type<
  typeof AutomationDraftSchema
>[];

/** Only effect boundaries consume fixtures; inline calls compute their own outputs. */
export function automationPreviewMockable(step: AutomationPlanStep): boolean {
  switch (step.type) {
    case "elgato":
    case "obs":
    case "first-words-reset":
    case "obs-request":
    case "obs-read":
    case "chat":
    case "alert":
    case "platform":
    case "http":
    case "streamlabs-wheel":
    case "discord":
    case "audio":
    case "midi":
    case "quote":
    case "enqueue":
    case "signal":
      return true;
    default:
      return false;
  }
}
