import * as Schema from "effect/Schema";
import {
  audienceInteractions,
  audienceQuestionError,
} from "../automation/audience";
const limits = audienceInteractions.predictions;
export const TwitchPredictionCreatePlanSchema = Schema.Struct({
  kind: Schema.Literal("twitch-prediction-create"),
  account_id: Schema.String.check(Schema.isPattern(/^[1-9][0-9]{0,99}$/)),
  title: Schema.String.check(Schema.isMaxLength(limits.titleLength)),
  outcomes: Schema.Array(
    Schema.String.check(Schema.isMaxLength(limits.choiceLength)),
  ).check(
    Schema.isMinLength(limits.minChoices),
    Schema.isMaxLength(limits.maxChoices),
  ),
  duration: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({
      minimum: limits.minDuration,
      maximum: limits.maxDuration,
    }),
  ),
}).check(
  Schema.makeFilter((plan) =>
    audienceQuestionError(
      "predictions",
      plan.title,
      plan.outcomes,
      plan.duration,
    ),
  ),
);
export type TwitchPredictionCreatePlan =
  typeof TwitchPredictionCreatePlanSchema.Type;
/** Preserve the existing creation response ID bound; end-action IDs have their own bound. */
const id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(2000));
export const TwitchPredictionCreateResultSchema = Schema.Union([
  Schema.Struct({
    prediction_id: id,
    title: Schema.String.check(Schema.isMaxLength(limits.titleLength)),
    status: Schema.Literal("active"),
    "prediction.Id": id,
    success: Schema.Literal(true),
    acknowledged: Schema.Literal(true),
    details_available: Schema.Literal(true),
  }),
  Schema.Struct({
    success: Schema.Literal(true),
    acknowledged: Schema.Literal(true),
    details_available: Schema.Literal(false),
  }),
]);
export type TwitchPredictionCreateResult =
  typeof TwitchPredictionCreateResultSchema.Type;
export const twitchPredictionCreateResultCapacity = {
  prediction_id: "\u0000".repeat(2000),
  title: "\u0000".repeat(limits.titleLength),
  status: "active",
  "prediction.Id": "\u0000".repeat(2000),
  success: false,
  acknowledged: false,
  details_available: false,
};
export const twitchPredictionCreateExample = {
  prediction_id: "prediction-example",
  title: "Will we finish the challenge?",
  status: "active",
  "prediction.Id": "prediction-example",
  success: true,
  acknowledged: true,
  details_available: true,
};
