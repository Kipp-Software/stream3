import * as Schema from "effect/Schema";
/** Preserve the existing explicit poll ID boundary, including saved templates. */
const pollId = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(512),
);
export const TwitchPollEndStatusSchema = Schema.Literals([
  "terminated",
  "archived",
]);
export const TwitchPollEndPlanSchema = Schema.Struct({
  kind: Schema.Literal("twitch-poll-end"),
  account_id: Schema.String.check(Schema.isPattern(/^[1-9][0-9]{0,99}$/)),
  poll_id: pollId,
  status: TwitchPollEndStatusSchema,
  selection: Schema.Literals(["active", "id"]),
});
export type TwitchPollEndPlan = typeof TwitchPollEndPlanSchema.Type;
export const TwitchPollEndResultSchema = Schema.Union([
  Schema.Struct({
    poll_id: pollId,
    title: Schema.String.check(Schema.isMaxLength(60)),
    status: TwitchPollEndStatusSchema,
    acknowledged: Schema.Literal(true),
    details_available: Schema.Literal(true),
  }),
  Schema.Struct({
    acknowledged: Schema.Literal(true),
    details_available: Schema.Literal(false),
  }),
]);
export const twitchPollEndResultCapacity = {
  poll_id: "\u0000".repeat(512),
  title: "\u0000".repeat(60),
  status: "terminated",
  acknowledged: false,
  details_available: false,
};
export const twitchPollEndExample = (
  status: typeof TwitchPollEndStatusSchema.Type,
) => ({
  poll_id: "poll-example",
  title: "Which game next?",
  status,
  acknowledged: true,
  details_available: true,
});
