import * as Schema from "effect/Schema";
export const twitchGoalTypes = [
  "channel.goal.begin",
  "channel.goal.progress",
  "channel.goal.end",
] as const;
export type TwitchGoalEventType = (typeof twitchGoalTypes)[number];
export const isTwitchGoalEvent = (type: string): type is TwitchGoalEventType =>
  twitchGoalTypes.some((value) => value === type);
export const TwitchGoalTypeSchema = Schema.Literals([
  "follow",
  "subscription",
  "subscription_count",
  "new_subscription",
  "new_subscription_count",
  "new_bit",
  "new_cheerer",
]);
const text = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const id = text(512).check(Schema.isMinLength(1));
const time = text(100).check(Schema.isMinLength(1));
const amount = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({
    minimum: Number.MIN_SAFE_INTEGER,
    maximum: Number.MAX_SAFE_INTEGER,
  }),
);
const common = {
  id,
  broadcaster_user_id: id,
  broadcaster_user_login: text(100).check(Schema.isMinLength(1)),
  broadcaster_user_name: text(200).check(Schema.isMinLength(1)),
  type: TwitchGoalTypeSchema,
  description: text(40),
  current_amount: amount,
  target_amount: amount,
  started_at: time,
};
export const TwitchGoalBeginProgressWireSchema = Schema.Struct({
  ...common,
  ended_at: Schema.optional(Schema.Never),
  is_achieved: Schema.optional(Schema.Never),
});
export const TwitchGoalEndWireSchema = Schema.Struct({
  ...common,
  ended_at: time,
  is_achieved: Schema.Boolean,
});
export function twitchGoalExample(type: TwitchGoalEventType) {
  const current =
    type === "channel.goal.begin"
      ? 10
      : type === "channel.goal.progress"
        ? 9
        : 20;
  return {
    account_id: "12345",
    id: "goal-example",
    broadcaster_user_id: "12345",
    broadcaster_user_login: "channel",
    broadcaster_user_name: "Channel",
    type: "subscription_count",
    description: "Community goal",
    current_amount: current,
    target_amount: 20,
    started_at: "2026-10-23T12:00:00.123456789Z",
    "goal.id": "goal-example",
    "goal.type": "subscription_count",
    "goal.description": "Community goal",
    "goal.currentAmount": current,
    "goal.targetAmount": 20,
    "goal.startedAt": "2026-10-23T12:00:00.123456789Z",
    ...(type === "channel.goal.end"
      ? {
          ended_at: "2026-10-23T13:00:00.123456789Z",
          is_achieved: true,
          "goal.endedAt": "2026-10-23T13:00:00.123456789Z",
        }
      : {}),
  };
}
