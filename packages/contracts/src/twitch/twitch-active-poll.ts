import * as Schema from "effect/Schema";
const text = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const count = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
/** Native indexing is zero-based; Streamer.bot's documented # base is unspecified. */
export const twitchPollChoiceIndices = [0, 1, 2, 3, 4] as const;
const choiceFields = {
  id: text(100).check(Schema.isMinLength(1)),
  title: text(25),
  votes: count,
  rewardVotes: count,
  totalVotes: count,
};
const baseFields = {
  "poll.Id": text(100).check(Schema.isMinLength(1)),
  "poll.Title": text(60),
  "poll.StartedAt": text(100),
  "poll.EndsAt": text(100),
  "poll.Duration": Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 15, maximum: 1800 }),
  ),
  "poll.DurationRemaining": count,
  "poll.votes": count,
  "poll.rewardVotes": count,
  "poll.totalVotes": count,
};
const choiceEntries = (length: number) =>
  twitchPollChoiceIndices
    .slice(0, length)
    .flatMap((index) =>
      Object.entries(choiceFields).map(
        ([key, schema]) => [`poll.choice${index}.${key}`, schema] as const,
      ),
    );
const activeSchema = (length: number) =>
  Schema.Struct({
    active: Schema.Literal(true),
    ...baseFields,
    "poll.choices.count": Schema.Literal(length),
    ...Object.fromEntries(choiceEntries(length)),
  });
export const TwitchActivePollResultSchema = Schema.Union([
  Schema.Struct({ active: Schema.Literal(false) }),
  activeSchema(2),
  activeSchema(3),
  activeSchema(4),
  activeSchema(5),
]);
export type TwitchActivePollResult = typeof TwitchActivePollResultSchema.Type;
export const twitchActivePollResultFields = [
  "active",
  ...Object.keys(baseFields),
  "poll.choices.count",
  ...choiceEntries(5).map(([key]) => key),
];
/** JSON-escaped bounds are conservative; this is capacity, not provider data. */
export function twitchActivePollResultCapacity(): Record<
  string,
  string | number | boolean
> {
  const result: Record<string, string | number | boolean> = {
    active: false,
    "poll.Id": "\u0000".repeat(100),
    "poll.Title": "\u0000".repeat(60),
    "poll.StartedAt": "\u0000".repeat(100),
    "poll.EndsAt": "\u0000".repeat(100),
    "poll.Duration": 1800,
    "poll.DurationRemaining": Number.MAX_SAFE_INTEGER,
    "poll.votes": Number.MAX_SAFE_INTEGER,
    "poll.rewardVotes": Number.MAX_SAFE_INTEGER,
    "poll.totalVotes": Number.MAX_SAFE_INTEGER,
    "poll.choices.count": 5,
  };
  for (const index of twitchPollChoiceIndices)
    for (const key of Object.keys(choiceFields))
      result[`poll.choice${index}.${key}`] =
        key === "id"
          ? "\u0000".repeat(100)
          : key === "title"
            ? "\u0000".repeat(25)
            : Number.MAX_SAFE_INTEGER;
  return result;
}
export const twitchActivePollExample: Record<
  string,
  string | number | boolean
> = {
  active: true,
  "poll.Id": "poll-example",
  "poll.Title": "Which game next?",
  "poll.StartedAt": "2026-10-23T12:00:00Z",
  "poll.EndsAt": "2026-10-23T12:05:00.000Z",
  "poll.Duration": 300,
  "poll.DurationRemaining": 120000,
  "poll.votes": 30,
  "poll.rewardVotes": 19,
  "poll.totalVotes": 49,
  "poll.choices.count": 3,
  ...Object.fromEntries(
    twitchPollChoiceIndices.slice(0, 3).flatMap((index) =>
      Object.entries({
        id: `choice-${index}`,
        title: ["Adventure", "Strategy", "Puzzle"][index]!,
        votes: 10,
        rewardVotes: [7, 6, 6][index]!,
        totalVotes: [17, 16, 16][index]!,
      }).map(([key, value]) => [`poll.choice${index}.${key}`, value]),
    ),
  ),
};
