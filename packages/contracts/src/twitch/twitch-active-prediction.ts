import * as Schema from "effect/Schema";
const text = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const count = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
/** Native zero-based indexing; Streamer.bot does not document its # index base. */
export const twitchPredictionOutcomeIndices = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9,
] as const;
const outcomeFields = {
  color: Schema.Literals(["BLUE", "PINK"]),
  id: text(100).check(Schema.isMinLength(1)),
  points: count,
  title: text(25),
  users: count,
};
export const twitchPredictionSnapshotBaseFields = (idLimit: number) => ({
  "prediction.CreatedAt": text(100).check(Schema.isMinLength(1)),
  "prediction.Id": text(idLimit).check(Schema.isMinLength(1)),
  "prediction.PredictionWindow": Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 30, maximum: 1800 }),
  ),
  "prediction.Title": text(45),
});
const baseFields = twitchPredictionSnapshotBaseFields(100);
const outcomeKeys = (index: number) =>
  Object.keys(outcomeFields).map((key) => `prediction.outcome${index}.${key}`);
const activeFields = Object.fromEntries(
  twitchPredictionOutcomeIndices.flatMap((index) =>
    Object.entries(outcomeFields).map(([key, schema]) => [
      `prediction.outcome${index}.${key}`,
      index < 2 ? schema : Schema.optional(schema),
    ]),
  ),
);
export const twitchPredictionSnapshotFields = (idLimit: number) => ({
  ...twitchPredictionSnapshotBaseFields(idLimit),
  ...activeFields,
});
export const twitchPredictionSnapshotComplete = (value: object) => {
  let absent = false;
  for (const index of twitchPredictionOutcomeIndices) {
    const present = outcomeKeys(index).filter(
      (key) => (value as Record<string, unknown>)[key] !== undefined,
    ).length;
    if (present === 0) absent = true;
    else if (absent || present !== 5)
      return "Prediction outcomes must be complete and contiguous.";
  }
  return true;
};
/** One active struct preserves all ten outcomes; complete groups must be contiguous. */
export const TwitchActivePredictionResultSchema = Schema.Union([
  Schema.Struct({ active: Schema.Literal(false) }),
  Schema.Struct({
    active: Schema.Literal(true),
    ...twitchPredictionSnapshotFields(100),
  }).check(Schema.makeFilter(twitchPredictionSnapshotComplete)),
]);
export type TwitchActivePredictionResult =
  typeof TwitchActivePredictionResultSchema.Type;
export const twitchActivePredictionResultFields = [
  "active",
  ...Object.keys(baseFields),
  ...twitchPredictionOutcomeIndices.flatMap(outcomeKeys),
];
/** Escaped worst-case strings and numeric widths reserve capacity before any read. */
export function twitchPredictionSnapshotCapacity(
  idLimit: number,
  outcomeCount: number = 10,
): Record<string, string | number | boolean> {
  const result: Record<string, string | number | boolean> = {
    active: false,
    "prediction.CreatedAt": "\u0000".repeat(100),
    "prediction.Id": "\u0000".repeat(idLimit),
    "prediction.PredictionWindow": 1800,
    "prediction.Title": "\u0000".repeat(45),
  };
  for (const index of twitchPredictionOutcomeIndices.slice(0, outcomeCount))
    for (const key of Object.keys(outcomeFields))
      result[`prediction.outcome${index}.${key}`] =
        key === "id"
          ? "\u0000".repeat(100)
          : key === "title"
            ? "\u0000".repeat(25)
            : key === "color"
              ? "BLUE"
              : Number.MAX_SAFE_INTEGER;
  return result;
}
export const twitchActivePredictionResultCapacity = () =>
  twitchPredictionSnapshotCapacity(100);
export const twitchActivePredictionExample: Record<
  string,
  string | number | boolean
> = {
  active: true,
  "prediction.CreatedAt": "2026-10-23T12:00:00Z",
  "prediction.Id": "prediction-example",
  "prediction.PredictionWindow": 300,
  "prediction.Title": "Which level will we reach?",
  ...Object.fromEntries(
    twitchPredictionOutcomeIndices.slice(0, 3).flatMap((index) =>
      Object.entries({
        color: "BLUE",
        id: `outcome-${index}`,
        points: [1200, 800, 400][index]!,
        title: ["Level 1", "Level 2", "Level 3"][index]!,
        users: [20, 12, 8][index]!,
      }).map(([key, value]) => [`prediction.outcome${index}.${key}`, value]),
    ),
  ),
};
