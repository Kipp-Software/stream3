import * as Schema from "effect/Schema";
import {
  gapIdentity,
  observationGapReasons,
  observationIntakeSchema,
} from "../automation/observation-intake";

export const ObsAutomationGapSchema = Schema.Struct({
  ...gapIdentity,
  reason: Schema.Literals(observationGapReasons),
});
export type ObsAutomationGap = Schema.Schema.Type<
  typeof ObsAutomationGapSchema
>;
export const ObsAutomationIntakeSchema = observationIntakeSchema(
  ObsAutomationGapSchema,
);
export type ObsAutomationIntake = Schema.Schema.Type<
  typeof ObsAutomationIntakeSchema
>;
