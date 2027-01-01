import type { AutomationPlatformOperation } from "../automation/automation-platform";
import * as Schema from "effect/Schema";
import {
  twitchPredictionSnapshotFields,
  twitchPredictionSnapshotComplete,
  twitchPredictionSnapshotCapacity,
  twitchActivePredictionExample,
  twitchActivePredictionResultFields,
} from "./twitch-active-prediction";
export const TwitchPredictionEndStatusSchema = Schema.Literals([
  "locked",
  "canceled",
]);
export type TwitchPredictionEndStatus =
  typeof TwitchPredictionEndStatusSchema.Type;
// Existing end responses had to equal the authored ID, whose bound is 512.
const id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512));
export const TwitchPredictionEndPlanSchema = Schema.Struct({
  kind: Schema.Literal("twitch-prediction-end"),
  account_id: Schema.String.check(Schema.isPattern(/^[1-9][0-9]{0,99}$/)),
  prediction_id: id,
  status: TwitchPredictionEndStatusSchema,
  selection: Schema.Literals(["active", "id"]),
});
export type TwitchPredictionEndPlan = typeof TwitchPredictionEndPlanSchema.Type;
const details = {
  active: Schema.Literal(false),
  ...twitchPredictionSnapshotFields(512),
  prediction_id: id,
  title: Schema.String.check(Schema.isMaxLength(45)),
  acknowledged: Schema.Literal(true),
  details_available: Schema.Literal(true),
};
export const TwitchPredictionEndResultSchema = Schema.Union([
  Schema.Struct({
    ...details,
    status: Schema.Literal("locked"),
    locked: Schema.Literal(true),
  }).check(Schema.makeFilter(twitchPredictionSnapshotComplete)),
  Schema.Struct({
    ...details,
    status: Schema.Literal("canceled"),
    cancelled: Schema.Literal(true),
  }).check(Schema.makeFilter(twitchPredictionSnapshotComplete)),
  Schema.Struct({
    acknowledged: Schema.Literal(true),
    details_available: Schema.Literal(false),
    locked: Schema.Literal(true),
  }),
  Schema.Struct({
    acknowledged: Schema.Literal(true),
    details_available: Schema.Literal(false),
    cancelled: Schema.Literal(true),
  }),
]);
export type TwitchPredictionEndResult =
  typeof TwitchPredictionEndResultSchema.Type;
export const twitchPredictionEndResultFields = (
  status: TwitchPredictionEndStatus,
) => [
  ...twitchActivePredictionResultFields,
  "prediction_id",
  "title",
  "status",
  "acknowledged",
  "details_available",
  status === "locked" ? "locked" : "cancelled",
];
export const twitchPredictionEndResultCapacity = (
  status: TwitchPredictionEndStatus,
) => ({
  ...twitchPredictionSnapshotCapacity(512),
  prediction_id: "\u0000".repeat(512),
  title: "\u0000".repeat(45),
  status,
  acknowledged: false,
  details_available: false,
  [status === "locked" ? "locked" : "cancelled"]: false,
});
export const twitchPredictionEndExample = (
  status: TwitchPredictionEndStatus,
) => ({
  ...twitchActivePredictionExample,
  active: false,
  prediction_id: "prediction-example",
  title: "Which level will we reach?",
  status,
  acknowledged: true,
  details_available: true,
  [status === "locked" ? "locked" : "cancelled"]: true,
});

export type TwitchPredictionEndOperation =
  | Extract<AutomationPlatformOperation, { type: "prediction-end-active" }>
  | (Extract<AutomationPlatformOperation, { type: "prediction-end" }> & {
      resolution: { status: TwitchPredictionEndStatus };
    });
export function isTwitchPredictionEndOperation(
  operation: AutomationPlatformOperation,
): operation is TwitchPredictionEndOperation {
  return (
    operation.type === "prediction-end-active" ||
    (operation.type === "prediction-end" &&
      operation.resolution.status !== "resolved")
  );
}
export function twitchPredictionEndOperationStatus(
  operation: TwitchPredictionEndOperation,
): TwitchPredictionEndStatus {
  return operation.type === "prediction-end-active"
    ? operation.status
    : operation.resolution.status;
}
