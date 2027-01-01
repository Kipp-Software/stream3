import type { AutomationRuntimeFields } from "../automation/automation-value";
import * as Schema from "effect/Schema";
const text = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const id = text(512).check(Schema.isMinLength(1));
const count = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
export const twitchPollEvents = [
  "poll_begin",
  "poll_progress",
  "poll_end",
] as const;
export type TwitchPollEvent = (typeof twitchPollEvents)[number];
export const isTwitchPollEvent = (value: string): value is TwitchPollEvent =>
  twitchPollEvents.some((event) => event === value);
export const TwitchPollEndEventStatusSchema = Schema.Literals([
  "completed",
  "terminated",
  "archived",
]);
export const TwitchPollChoiceSchema = Schema.Struct({
  id,
  title: text(25),
  bits_votes: Schema.optional(count),
  channel_points_votes: Schema.optional(count),
  votes: Schema.optional(count),
});
const fields = {
  id,
  broadcaster_user_id: text(100).check(Schema.isMinLength(1)),
  broadcaster_user_login: text(100).check(Schema.isMinLength(1)),
  broadcaster_user_name: text(200).check(Schema.isMinLength(1)),
  title: text(60),
  choices: Schema.Array(TwitchPollChoiceSchema).check(
    Schema.isMinLength(2),
    Schema.isMaxLength(5),
  ),
  bits_voting: Schema.Struct({
    is_enabled: Schema.Literal(false),
    amount_per_vote: Schema.Literal(0),
  }),
  channel_points_voting: Schema.Struct({
    is_enabled: Schema.Boolean,
    amount_per_vote: Schema.Number.check(
      Schema.isInt(),
      Schema.isBetween({ minimum: 0, maximum: 1000000 }),
    ),
  }),
  started_at: text(100).check(Schema.isMinLength(1)),
};
const scheduled = { ends_at: text(100).check(Schema.isMinLength(1)) };
const ended = {
  ended_at: text(100).check(Schema.isMinLength(1)),
  status: TwitchPollEndEventStatusSchema,
};
export const TwitchPollWireSchema = Schema.Union([
  Schema.Struct({ ...fields, ...scheduled }),
  Schema.Struct({ ...fields, ...ended }),
]);
const totals = {
  total_votes: Schema.optional(count),
  regular_votes: Schema.optional(count),
  channel_points_votes: Schema.optional(count),
};
export const TwitchPollPayloadSchema = Schema.Union([
  Schema.Struct({ ...fields, ...scheduled, ...totals }),
  Schema.Struct({
    ...fields,
    ...ended,
    ...totals,
    winning_choice: Schema.NullOr(
      Schema.Struct({ id, title: text(25), votes: count }),
    ),
  }),
]);
export type TwitchPollPayload = typeof TwitchPollPayloadSchema.Type;
/** Samples are complete snapshots; actual begin counts may be absent. */
export function twitchPollEventExample(
  event: TwitchPollEvent,
  status: "completed" | "terminated" | "archived" = "completed",
): AutomationRuntimeFields {
  const choices = ["Adventure", "Strategy", "Puzzle"].map((title, i) => ({
    id: `choice-${i}`,
    title,
    bits_votes: 0,
    channel_points_votes: i === 0 ? 2 : 1,
    votes: i === 0 ? 12 : 6,
  }));
  const poll = {
    id: "poll-example",
    broadcaster_user_id: "123",
    broadcaster_user_login: "streamer",
    broadcaster_user_name: "Streamer",
    title: "Which game next?",
    choices,
    bits_voting: { is_enabled: false as const, amount_per_vote: 0 as const },
    channel_points_voting: { is_enabled: true, amount_per_vote: 100 },
    started_at: "2026-10-23T12:00:00Z",
    total_votes: 24,
    regular_votes: 20,
    channel_points_votes: 4,
    ...(event === "poll_end"
      ? {
          ended_at: "2026-10-23T12:05:00Z",
          status,
          winning_choice:
            status === "completed"
              ? { id: "choice-0", title: "Adventure", votes: 12 }
              : null,
        }
      : { ends_at: "2026-10-23T12:05:00Z" }),
  };
  return {
    title: poll.title,
    status: event === "poll_end" ? status : "active",
    interaction_id: poll.id,
    option_count: choices.length,
    total_votes: 24,
    ...Object.fromEntries<string | number>(
      choices.flatMap((choice, index) => [
        [`option_${index + 1}_title`, choice.title],
        [`option_${index + 1}_votes`, choice.votes],
      ]),
    ),
    ...(event === "poll_end"
      ? { winning_option: status === "completed" ? "Adventure" : "" }
      : {}),
    poll,
    "poll.Id": poll.id,
    "poll.Title": poll.title,
    "poll.StartedAt": poll.started_at,
    "poll.choices.count": choices.length,
    "poll.votes": 20,
    "poll.rewardVotes": 4,
    "poll.totalVotes": 24,
    ...(event === "poll_end"
      ? {
          "poll.endedAt": "2026-10-23T12:05:00Z",
          "poll.ElapsedDuration": 300,
          "poll.DurationRemaining": 0,
        }
      : {
          "poll.EndsAt": "2026-10-23T12:05:00Z",
          "poll.Duration": 300,
          "poll.DurationRemaining": 120000,
        }),
  };
}
export const twitchPollEventFieldLabels: Record<string, string> = {
  poll: "Poll details (object)",
  "poll.Id": "Poll ID",
  "poll.Title": "Poll title",
  "poll.StartedAt": "Started at",
  "poll.EndsAt": "Scheduled end",
  "poll.endedAt": "Ended at",
  "poll.Duration": "Scheduled seconds",
  "poll.ElapsedDuration": "Elapsed seconds",
  "poll.DurationRemaining": "Remaining milliseconds (snapshot)",
  "poll.choices.count": "Choice count",
  "poll.votes": "Regular votes",
  "poll.rewardVotes": "Channel Points votes",
  "poll.totalVotes": "Total votes",
};
