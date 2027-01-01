import * as Schema from "effect/Schema";
import { isProviderTimestamp } from "@stream3/providers/provider-time";
import type { AutomationPlatformResult } from "@stream3/contracts";
const text = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const id = text(100).check(Schema.isMinLength(1));
const integer = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
export const twitchPredictionSnapshotSchema = (idLimit: number) =>
  Schema.Struct({
    id: text(idLimit).check(Schema.isMinLength(1)),
    title: text(45),
    created_at: text(100).check(Schema.makeFilter(isProviderTimestamp)),
    prediction_window: Schema.Number.check(
      Schema.isInt(),
      Schema.isBetween({ minimum: 30, maximum: 1800 }),
    ),
    outcomes: Schema.Array(
      Schema.Struct({
        id,
        title: text(25),
        color: Schema.Literals(["BLUE", "PINK"]),
        users: integer,
        channel_points: integer,
      }),
    ).check(Schema.isMinLength(2), Schema.isMaxLength(10)),
  });

export type TwitchPredictionSnapshot = Schema.Schema.Type<
  ReturnType<typeof twitchPredictionSnapshotSchema>
>;
export function predictionSnapshotFields(
  prediction: TwitchPredictionSnapshot,
): AutomationPlatformResult {
  if (
    new Set(prediction.outcomes.map((outcome) => outcome.id)).size !==
    prediction.outcomes.length
  )
    throw Error("Duplicate prediction outcomes");
  const result: AutomationPlatformResult = {
    "prediction.Id": prediction.id,
    "prediction.Title": prediction.title,
    "prediction.CreatedAt": prediction.created_at,
    "prediction.PredictionWindow": prediction.prediction_window,
  };
  prediction.outcomes.forEach((outcome, index) => {
    result[`prediction.outcome${index}.id`] = outcome.id;
    result[`prediction.outcome${index}.title`] = outcome.title;
    result[`prediction.outcome${index}.color`] = outcome.color;
    result[`prediction.outcome${index}.users`] = outcome.users;
    result[`prediction.outcome${index}.points`] = outcome.channel_points;
  });
  return result;
}
