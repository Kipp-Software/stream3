import * as Schema from "effect/Schema";
import type { AutomationRuntimeFields } from "../automation/automation-value";
const text = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const id = text(512).check(Schema.isMinLength(1));
const timestamp = text(100).check(Schema.isMinLength(1));
const count = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
export const twitchPredictionEvents = [
  "prediction_begin",
  "prediction_progress",
  "prediction_lock",
  "prediction_end",
] as const;
export type TwitchPredictionEvent = (typeof twitchPredictionEvents)[number];
export const isTwitchPredictionEvent = (
  value: string,
): value is TwitchPredictionEvent =>
  twitchPredictionEvents.some((event) => event === value);
export const TwitchPredictionEndEventStatusSchema = Schema.Literals([
  "resolved",
  "canceled",
]);
export const TwitchPredictionEventOutcomeSchema = Schema.Struct({
  id,
  title: text(25),
  color: Schema.Literals(["blue", "pink"]),
  users: Schema.optional(count),
  channel_points: Schema.optional(count),
});
const base = {
  id,
  broadcaster_user_id: id,
  broadcaster_user_login: text(100).check(Schema.isMinLength(1)),
  broadcaster_user_name: text(200).check(Schema.isMinLength(1)),
  title: text(45),
  outcomes: Schema.Array(TwitchPredictionEventOutcomeSchema).check(
    Schema.isMinLength(2),
    Schema.isMaxLength(10),
  ),
  started_at: timestamp,
};
export const TwitchPredictionEventWireSchema = Schema.Union([
  Schema.Struct({ ...base, locks_at: timestamp }),
  Schema.Struct({ ...base, locked_at: timestamp }),
  Schema.Struct({
    ...base,
    ended_at: timestamp,
    status: Schema.Literal("resolved"),
    winning_outcome_id: id,
  }),
  Schema.Struct({
    ...base,
    ended_at: timestamp,
    status: Schema.Literal("canceled"),
    winning_outcome_id: Schema.Null,
  }),
]);
export const TwitchPredictionEventPayloadSchema =
  TwitchPredictionEventWireSchema;
export type TwitchPredictionEventPayload =
  typeof TwitchPredictionEventPayloadSchema.Type;
/** Samples have complete counts. Real notifications may omit counts in every phase. */
export function twitchPredictionEventExample(
  event: TwitchPredictionEvent,
  status: "resolved" | "canceled" = "resolved",
): AutomationRuntimeFields {
  const outcomes = ["Level 1", "Level 2", "Level 3"].map((title, index) => ({
    id: `outcome-${index}`,
    title,
    color: "blue" as const,
    users: [20, 12, 8][index]!,
    channel_points: [1200, 800, 400][index]!,
  }));
  const started_at = "2026-10-23T12:00:00Z";
  const prediction = {
    id: "prediction-example",
    broadcaster_user_id: "123",
    broadcaster_user_login: "streamer",
    broadcaster_user_name: "Streamer",
    title: "Which level will we reach?",
    outcomes,
    started_at,
    ...(event === "prediction_end"
      ? {
          ended_at: "2026-10-23T12:06:00Z",
          status,
          winning_outcome_id: status === "resolved" ? "outcome-0" : null,
        }
      : event === "prediction_lock"
        ? { locked_at: "2026-10-23T12:05:00Z" }
        : { locks_at: "2026-10-23T12:05:00Z" }),
  };
  return {
    title: prediction.title,
    status:
      event === "prediction_end"
        ? status
        : event === "prediction_lock"
          ? "locked"
          : "active",
    interaction_id: prediction.id,
    option_count: outcomes.length,
    total_points: 2400,
    ...Object.fromEntries<string | number>(
      outcomes.flatMap((item, index) => [
        [`option_${index + 1}_title`, item.title],
        [`option_${index + 1}_votes`, item.users],
        [`option_${index + 1}_points`, item.channel_points],
      ]),
    ),
    ...(event === "prediction_end"
      ? { winning_option: status === "resolved" ? "Level 1" : "" }
      : {}),
    prediction,
    "prediction.Id": prediction.id,
    "prediction.Title": prediction.title,
    "prediction.CreatedAt": started_at,
    ...(event === "prediction_end"
      ? {
          "prediction.EndedAt": "2026-10-23T12:06:00Z",
          "prediction.ElapsedDuration": 360,
          ...(status === "resolved"
            ? {
                "prediction.winningOutcome.id": "outcome-0",
                "prediction.winningOutcome.title": "Level 1",
                "prediction.winningOutcome.color": "BLUE",
                "prediction.winningOutcome.users": 20,
                "prediction.winningOutcome.points": 1200,
              }
            : {}),
        }
      : event === "prediction_lock"
        ? {
            "prediction.LockedAt": "2026-10-23T12:05:00Z",
            "prediction.ElapsedDuration": 300,
          }
        : {
            "prediction.LocksAt": "2026-10-23T12:05:00Z",
            "prediction.PredictionWindow": 300,
          }),
  };
}
export const twitchPredictionEventFieldLabels: Record<string, string> = {
  prediction: "Prediction details (object)",
  "prediction.Id": "Prediction ID",
  "prediction.Title": "Prediction title",
  "prediction.CreatedAt": "Created at",
  "prediction.LocksAt": "Scheduled lock",
  "prediction.PredictionWindow": "Scheduled window (seconds)",
  "prediction.LockedAt": "Locked at",
  "prediction.EndedAt": "Ended at",
  "prediction.ElapsedDuration": "Elapsed seconds",
  "prediction.winningOutcome.id": "Winning outcome ID",
  "prediction.winningOutcome.title": "Winning outcome title",
  "prediction.winningOutcome.color": "Winning outcome color",
  "prediction.winningOutcome.users": "Winning outcome users (when supplied)",
  "prediction.winningOutcome.points": "Winning outcome points (when supplied)",
};
