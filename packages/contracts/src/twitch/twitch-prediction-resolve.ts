import * as Schema from "effect/Schema";
import type { AutomationPlatformOperation } from "../automation/automation-platform";
import {
  twitchPredictionSnapshotFields,
  twitchPredictionSnapshotComplete,
  twitchPredictionSnapshotCapacity,
  twitchActivePredictionResultFields,
  twitchActivePredictionExample,
} from "./twitch-active-prediction";
const text = (max: number) =>
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(max));
export const TwitchPredictionWinnerIndexSchema = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: 9 }),
);
const reference = /^\{\{\s*[\w.]+\s*\}\}$/;
export const twitchPredictionWinnerSchema = (draft: boolean) =>
  Schema.Union([
    Schema.Struct({
      type: Schema.Literal("index"),
      index: draft
        ? Schema.Union([
            Schema.Number,
            Schema.String.check(Schema.isMaxLength(2000)),
          ])
        : Schema.Union([
            TwitchPredictionWinnerIndexSchema,
            Schema.String.check(
              Schema.isMaxLength(2000),
              Schema.isPattern(reference),
            ),
          ]),
    }),
    Schema.Struct({
      type: Schema.Literal("title"),
      title: Schema.String.check(
        Schema.isMaxLength(2000),
        ...(draft
          ? []
          : [
              Schema.makeFilter(
                (value: string) =>
                  value.includes("{{") ||
                  (value.trim().length > 0 && value.length <= 25) ||
                  "Enter an exact outcome title of 1–25 characters.",
              ),
            ]),
      ),
    }),
  ]);
export function resolveTwitchPredictionWinner(
  winner:
    | { type: "index"; index: number | string }
    | { type: "title"; title: string },
): { type: "index"; index: number } | { type: "title"; title: string } {
  if (winner.type === "title") {
    if (!winner.title.trim() || winner.title.length > 25)
      throw new Error("Enter an exact outcome title of 1–25 characters.");
    return winner;
  }
  const index =
    typeof winner.index === "string" && /^[0-9]$/.test(winner.index)
      ? Number(winner.index)
      : winner.index;
  if (
    typeof index !== "number" ||
    !Number.isInteger(index) ||
    index < 0 ||
    index > 9
  )
    throw new Error("Outcome index must resolve to one integer from 0 to 9.");
  return { type: "index", index };
}
const common = {
  kind: Schema.Literal("twitch-prediction-resolve"),
  account_id: Schema.String.check(Schema.isPattern(/^[1-9][0-9]{0,99}$/)),
  prediction_id: text(512),
  winning_outcome_id: text(512),
};
const outcomes = Schema.Array(
  Schema.Struct({ id: text(100), title: text(25) }),
).check(Schema.isMinLength(2), Schema.isMaxLength(10));
export const TwitchPredictionResolvePlanSchema = Schema.Union([
  Schema.Struct({ ...common, selection: Schema.Literal("id") }),
  Schema.Struct({
    ...common,
    selection: Schema.Literal("index"),
    index: TwitchPredictionWinnerIndexSchema,
    outcomes,
  }),
  Schema.Struct({
    ...common,
    selection: Schema.Literal("title"),
    title: text(25),
    outcomes,
  }),
]).check(
  Schema.makeFilter((plan) => {
    if (plan.selection === "id") return true;
    if (
      new Set(plan.outcomes.map((item) => item.id)).size !==
      plan.outcomes.length
    )
      return "Prediction outcome identities must be unique.";
    const selected =
      plan.selection === "index"
        ? plan.outcomes[plan.index]
        : plan.outcomes.filter((item) => item.title === plan.title).length === 1
          ? plan.outcomes.find((item) => item.title === plan.title)
          : undefined;
    return (
      selected?.id === plan.winning_outcome_id ||
      "Prediction winner must match the pinned selection."
    );
  }),
);
export type TwitchPredictionResolvePlan =
  typeof TwitchPredictionResolvePlanSchema.Type;
export type TwitchPredictionResolveOperation =
  | Extract<AutomationPlatformOperation, { type: "prediction-resolve-latest" }>
  | (Extract<AutomationPlatformOperation, { type: "prediction-end" }> & {
      resolution: { status: "resolved"; winningOutcomeId: string };
    });
export function isTwitchPredictionResolveOperation(
  op: AutomationPlatformOperation,
): op is TwitchPredictionResolveOperation {
  return (
    op.type === "prediction-resolve-latest" ||
    (op.type === "prediction-end" && op.resolution.status === "resolved")
  );
}
const count = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
export const twitchPredictionWinnerFields = {
  "prediction.winningIndex": TwitchPredictionWinnerIndexSchema,
  "prediction.winningOutcome.id": text(100),
  "prediction.winningOutcome.color": Schema.Literals(["BLUE", "PINK"]),
  "prediction.winningOutcome.points": count,
  "prediction.winningOutcome.users": count,
  "prediction.winningCutcome.title": text(25),
};
export const TwitchPredictionResolveLatestResultSchema = Schema.Union([
  Schema.Struct({
    active: Schema.Literal(false),
    ...twitchPredictionSnapshotFields(512),
    ...twitchPredictionWinnerFields,
    success: Schema.Literal(true),
    acknowledged: Schema.Literal(true),
    details_available: Schema.Literal(true),
  }).check(Schema.makeFilter(twitchPredictionSnapshotComplete)),
  Schema.Struct({
    success: Schema.Literal(true),
    acknowledged: Schema.Literal(true),
    details_available: Schema.Literal(false),
  }),
]);
export const TwitchPredictionResolveIdResultSchema = Schema.Union([
  Schema.Struct({
    prediction_id: text(512),
    title: Schema.String.check(Schema.isMaxLength(45)),
    status: Schema.Literal("resolved"),
    acknowledged: Schema.Literal(true),
    details_available: Schema.Literal(true),
  }),
  Schema.Struct({
    acknowledged: Schema.Literal(true),
    details_available: Schema.Literal(false),
  }),
]);
export const TwitchPredictionResolveResultSchema = Schema.Union([
  TwitchPredictionResolveLatestResultSchema,
  TwitchPredictionResolveIdResultSchema,
]);
export type TwitchPredictionResolveResult =
  typeof TwitchPredictionResolveResultSchema.Type;
export const twitchPredictionResolveIdCapacity = {
  prediction_id: "\u0000".repeat(512),
  title: "\u0000".repeat(45),
  status: "resolved",
  acknowledged: false,
  details_available: false,
};
export const twitchPredictionResolveInitialCapacity = (
  op: TwitchPredictionResolveOperation,
) =>
  op.type === "prediction-end"
    ? twitchPredictionResolveIdCapacity
    : { success: false, acknowledged: false, details_available: false };
export const twitchPredictionResolveResultCapacity = (
  plan: TwitchPredictionResolvePlan,
) =>
  plan.selection === "id"
    ? twitchPredictionResolveIdCapacity
    : {
        ...twitchPredictionSnapshotCapacity(512, plan.outcomes.length),
        "prediction.winningIndex": 9,
        "prediction.winningOutcome.id": "\u0000".repeat(100),
        "prediction.winningOutcome.color": "BLUE",
        "prediction.winningOutcome.points": Number.MAX_SAFE_INTEGER,
        "prediction.winningOutcome.users": Number.MAX_SAFE_INTEGER,
        "prediction.winningCutcome.title": "\u0000".repeat(25),
        success: false,
        acknowledged: false,
        details_available: false,
      };
export const twitchPredictionResolveFields = (latest: boolean) =>
  latest
    ? [
        ...twitchActivePredictionResultFields,
        ...Object.keys(twitchPredictionWinnerFields),
        "success",
        "acknowledged",
        "details_available",
      ]
    : ["prediction_id", "title", "status", "acknowledged", "details_available"];
export function twitchPredictionResolveExample(
  op: TwitchPredictionResolveOperation,
): Record<string, string | number | boolean> {
  if (op.type === "prediction-end")
    return {
      prediction_id: "prediction-example",
      title: "Which level will we reach?",
      status: "resolved",
      acknowledged: true,
      details_available: true,
    };
  const winner = resolveTwitchPredictionWinner(op.winner);
  const index =
    winner.type === "index"
      ? winner.index
      : ["Level 1", "Level 2", "Level 3"].indexOf(winner.title) >= 0
        ? ["Level 1", "Level 2", "Level 3"].indexOf(winner.title)
        : 0;
  const title = winner.type === "title" ? winner.title : `Level ${index + 1}`;
  const result: Record<string, string | number | boolean> = {
    ...twitchActivePredictionExample,
    active: false,
  };
  for (let i = 3; i <= index; i++)
    for (const [key, value] of Object.entries({
      id: `outcome-${i}`,
      title: `Level ${i + 1}`,
      color: "BLUE",
      users: 0,
      points: 0,
    }))
      result[`prediction.outcome${i}.${key}`] = value;
  result[`prediction.outcome${index}.title`] = title;
  return {
    ...result,
    "prediction.winningIndex": index,
    "prediction.winningOutcome.id": `outcome-${index}`,
    "prediction.winningOutcome.color": "BLUE",
    "prediction.winningOutcome.points":
      result[`prediction.outcome${index}.points`]!,
    "prediction.winningOutcome.users":
      result[`prediction.outcome${index}.users`]!,
    "prediction.winningCutcome.title": title,
    success: true,
    acknowledged: true,
    details_available: true,
  };
}
