import * as Schema from "effect/Schema";
const count = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
export const TwitchSubscriberCountResultSchema = Schema.Struct({
  subscriberCount: count,
  subscriberPoints: count,
});
export type TwitchSubscriberCountResult =
  typeof TwitchSubscriberCountResultSchema.Type;
export const twitchSubscriberCountResultFields = Object.keys(
  TwitchSubscriberCountResultSchema.fields,
);
export const twitchSubscriberCountResultCapacity = {
  subscriberCount: Number.MAX_SAFE_INTEGER,
  subscriberPoints: Number.MAX_SAFE_INTEGER,
};
export const twitchSubscriberCountExample = {
  subscriberCount: 42,
  subscriberPoints: 60,
};
