import * as Schema from "effect/Schema";
import { KickRewardIdSchema } from "./kick-rewards";
import type { AutomationRuntimeFields } from "../automation/automation-value";

const text = (maximum: number) =>
  Schema.String.check(Schema.isMaxLength(maximum));
const identity = {
  user_id: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
  ),
  username: text(200).check(Schema.isMinLength(1)),
  is_anonymous: Schema.optional(Schema.Literal(false)),
};
/** Documented v1 reward update; the adapter owns timestamp and URI expansion validation. */
export const KickRewardRedemptionWireSchema = Schema.Struct({
  id: KickRewardIdSchema,
  user_input: text(2000),
  status: Schema.Literals(["pending", "accepted", "rejected"]),
  redeemed_at: text(100).check(Schema.isMinLength(1)),
  reward: Schema.Struct({
    id: KickRewardIdSchema,
    title: text(2000),
    description: text(2000),
    cost: Schema.Number.check(
      Schema.isInt(),
      Schema.isBetween({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
    ),
  }),
  redeemer: Schema.Struct({
    ...identity,
    channel_slug: Schema.optional(text(50).check(Schema.isMinLength(1))),
  }),
  broadcaster: Schema.Struct({
    ...identity,
    profile_picture: Schema.optional(text(2000)),
  }),
});
export type KickRewardRedemptionWire =
  typeof KickRewardRedemptionWireSchema.Type;

/** Sample automation fields include canonical actor-owned aliases supplied by activityInput. */
export const kickRewardRedemptionExample = {
  account_id: "123",
  broadcaster_user_id: "123",
  broadcaster_username: "Owner",
  broadcastUser: "Owner",
  broadcastUsername: "Owner",
  broadcastUserId: "123",
  broadcastUserProfileImage: "https://example.com/owner.webp",
  user: "Viewer",
  userName: "viewer",
  userId: "456",
  userType: "kick",
  user_name_status: "available",
  user_attributes_status: "unavailable",
  reward_configuration_status: "unavailable",
  raw_input_escaped_status: "available",
  rawInputEscaped: "A song",
  rawInput: "A song",
  rawInputUrlEncoded: "A%20song",
  "reward.id": "01ARZ3NDEKTSV4RRFFQ69G5FAV",
  "reward.title": "Song",
  "reward.description": "Choose one",
  "reward.cost": 500,
  redeemed_at: "2026-10-25T10:00:00.123456789-04:00",
  reward_description: "Choose one",
  name: "Viewer",
  platform: "kick",
  level: "Song",
  quantity: 500,
  unit: "points",
  message: "A song",
  reward_id: "01ARZ3NDEKTSV4RRFFQ69G5FAV",
  redemption_id: "01ARZ3NDEKTSV4RRFFQ69G5FAW",
  providerType: "channel.reward.redemption.updated",
  status: "pending",
  counter: 1,
  userCounter: 1,
} as const satisfies AutomationRuntimeFields;
