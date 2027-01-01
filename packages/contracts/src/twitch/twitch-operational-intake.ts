import * as Schema from "effect/Schema";
import {
  gapIdentity,
  observationGapReasons,
  observationIntakeSchema,
} from "../automation/observation-intake";

export const TwitchOperationalGapSchema = Schema.Struct({
  ...gapIdentity,
  accountId: Schema.optional(
    Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100)),
  ),
  reason: Schema.Literals([...observationGapReasons, "disconnected"]),
});
export type TwitchOperationalGap = Schema.Schema.Type<
  typeof TwitchOperationalGapSchema
>;
export const TwitchOperationalIntakeSchema = observationIntakeSchema(
  TwitchOperationalGapSchema,
);
export type TwitchOperationalIntake = Schema.Schema.Type<
  typeof TwitchOperationalIntakeSchema
>;
