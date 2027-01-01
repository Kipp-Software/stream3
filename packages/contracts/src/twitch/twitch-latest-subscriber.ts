import * as Schema from "effect/Schema";
import { isProviderTimestamp } from "../integrations/provider-time";

const text = (maximum: number) =>
  Schema.String.check(Schema.isMaxLength(maximum));
const nonempty = (maximum: number) =>
  text(maximum).check(Schema.isMinLength(1));
const userId = nonempty(100).check(Schema.isPattern(/^[1-9][0-9]*$/));
export const TwitchLatestSubscriberObservationSchema = Schema.Struct({
  accountId: userId,
  messageId: nonempty(512).check(
    Schema.makeFilter((value) => !/[\p{Cc}\p{Cf}]/u.test(value)),
  ),
  messageTimestamp: nonempty(100).check(Schema.makeFilter(isProviderTimestamp)),
  userId,
  userLogin: nonempty(100),
  userName: nonempty(200),
  tier: Schema.Literals(["1000", "2000", "3000"]),
  isGift: Schema.Boolean,
});
export type TwitchLatestSubscriberObservation =
  typeof TwitchLatestSubscriberObservationSchema.Type;
const sourceFields = {
  "latestSubscriber.userName": nonempty(200),
  "latestSubscriber.userLogin": nonempty(100),
  "latestSubscriber.userId": userId,
  "latestSubscriber.tier": Schema.Literals(["Tier1", "Tier2", "Tier3"]),
  "latestSubscriber.isGift": Schema.Boolean,
  "latestSubscriber.planName": Schema.optional(text(2000)),
};
const found = Schema.Struct({
  found: Schema.Literal(true),
  plan_status: Schema.Literals([
    "available",
    "missing-permission",
    "unavailable",
  ]),
  ...sourceFields,
}).check(
  Schema.makeFilter(
    (value) =>
      (value.plan_status === "available") ===
      (value["latestSubscriber.planName"] !== undefined),
  ),
);
export const TwitchLatestSubscriberResultSchema = Schema.Union([
  found,
  Schema.Struct({
    found: Schema.Literal(false),
    plan_status: Schema.optional(Schema.Never),
    ...Object.fromEntries(
      Object.keys(sourceFields).map((key) => [
        key,
        Schema.optional(Schema.Never),
      ]),
    ),
  }),
]);
export type TwitchLatestSubscriberResult =
  typeof TwitchLatestSubscriberResultSchema.Type;
export const twitchLatestSubscriberResultFields = [
  "found",
  "plan_status",
  ...Object.keys(sourceFields),
];
export const twitchLatestSubscriberResultCapacity = {
  found: true,
  plan_status: "available",
  "latestSubscriber.userName": "\u0000".repeat(200),
  "latestSubscriber.userLogin": "\u0000".repeat(100),
  "latestSubscriber.userId": "9".repeat(100),
  "latestSubscriber.tier": "Tier3",
  "latestSubscriber.isGift": false,
  "latestSubscriber.planName": "\u0000".repeat(2000),
};
export const twitchLatestSubscriberExample = {
  found: true,
  plan_status: "available",
  "latestSubscriber.userName": "Alex",
  "latestSubscriber.userLogin": "alex",
  "latestSubscriber.userId": "456",
  "latestSubscriber.tier": "Tier1",
  "latestSubscriber.isGift": false,
  "latestSubscriber.planName": "Channel Subscription (example)",
} satisfies TwitchLatestSubscriberResult;
export const twitchLatestSubscriberMinimalExample = {
  found: true,
  plan_status: "unavailable",
  "latestSubscriber.userName": "Alex",
  "latestSubscriber.userLogin": "alex",
  "latestSubscriber.userId": "456",
  "latestSubscriber.tier": "Tier1",
  "latestSubscriber.isGift": false,
} satisfies TwitchLatestSubscriberResult;
