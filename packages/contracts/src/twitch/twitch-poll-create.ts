import * as Schema from "effect/Schema";
import {
  audienceInteractions,
  audienceQuestionError,
} from "../automation/audience";
export const twitchPollPointsMaximum = 1_000_000;
export const TwitchPollPointsSchema = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: twitchPollPointsMaximum }),
);
export function twitchPollPointsError(value: unknown): string | undefined {
  return value === undefined ||
    (typeof value === "number" &&
      Number.isSafeInteger(value) &&
      value >= 0 &&
      value <= twitchPollPointsMaximum)
    ? undefined
    : "Channel points per vote must be an integer from 0 to 1,000,000.";
}
export const TwitchPollCreatePlanSchema = Schema.Struct({
  kind: Schema.Literal("twitch-poll-create"),
  account_id: Schema.String.check(Schema.isPattern(/^[1-9][0-9]{0,99}$/)),
  title: Schema.String.check(
    Schema.isMaxLength(audienceInteractions.polls.titleLength),
  ),
  choices: Schema.Array(
    Schema.String.check(
      Schema.isMaxLength(audienceInteractions.polls.choiceLength),
    ),
  ).check(
    Schema.isMinLength(audienceInteractions.polls.minChoices),
    Schema.isMaxLength(audienceInteractions.polls.maxChoices),
  ),
  duration: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({
      minimum: audienceInteractions.polls.minDuration,
      maximum: audienceInteractions.polls.maxDuration,
    }),
  ),
  channel_points_per_vote: TwitchPollPointsSchema,
}).check(
  Schema.makeFilter((value) =>
    audienceQuestionError("polls", value.title, value.choices, value.duration),
  ),
);
export type TwitchPollCreatePlan = typeof TwitchPollCreatePlanSchema.Type;
const id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100));
export const TwitchPollCreateResultSchema = Schema.Union([
  Schema.Struct({
    poll_id: id,
    title: Schema.String.check(Schema.isMaxLength(60)),
    status: Schema.Literals([
      "active",
      "completed",
      "terminated",
      "archived",
      "moderated",
      "invalid",
    ]),
    pollId: id,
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
export const twitchPollCreateResultCapacity = {
  poll_id: "\u0000".repeat(100),
  title: "\u0000".repeat(60),
  status: "terminated",
  pollId: "\u0000".repeat(100),
  success: false,
  acknowledged: false,
  details_available: false,
};
export const twitchPollCreateExample = {
  poll_id: "poll-example",
  title: "Which game next?",
  status: "active",
  pollId: "poll-example",
  success: true,
  acknowledged: true,
  details_available: true,
};
