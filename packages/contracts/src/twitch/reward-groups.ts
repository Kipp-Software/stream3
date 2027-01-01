import {
  RewardBatchResultSchema,
  rewardBatchResultCapacity,
  rewardBatchExample,
} from "./reward-batch";
import { RewardCounterProviderSchema } from "./reward-counters";
import { KickRewardIdSchema } from "../kick/kick-rewards";
import * as Schema from "effect/Schema";
import type { AutomationPlatformOperation } from "../automation/automation-platform";
const uuid = Schema.String.check(Schema.isUUID());
const revision = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
);
const rewardId = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(512),
);
const count = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: 50 }),
);
const identity = {
  provider: RewardCounterProviderSchema,
  accountId: Schema.String.check(Schema.isPattern(/^[1-9][0-9]{0,99}$/)),
  clientId: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100)),
};
export const RewardGroupNameSchema = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(100),
  Schema.makeFilter(
    (value) => value.trim().length > 0 || "Enter a group name.",
  ),
  // eslint-disable-next-line no-control-regex
  Schema.isPattern(/^[^\u0000-\u001f\u007f]+$/),
);
const members = Schema.Array(rewardId).check(
  Schema.isMaxLength(50),
  Schema.makeFilter(
    (ids) => new Set(ids).size === ids.length || "Reward IDs must be unique.",
  ),
);
const metadata = {
  id: uuid,
  revision,
  ...identity,
  name: RewardGroupNameSchema,
};
export const RewardGroupSchema = Schema.Struct({
  ...metadata,
  rewardIds: members,
}).check(
  Schema.makeFilter(
    (row) =>
      row.provider !== "kick" ||
      row.rewardIds.every(Schema.is(KickRewardIdSchema)) ||
      "Enter exact Kick reward ULIDs.",
  ),
);
export type RewardGroup = typeof RewardGroupSchema.Type;
export const RewardGroupSummarySchema = Schema.Struct({
  ...metadata,
  memberCount: count,
});
export type RewardGroupSummary = typeof RewardGroupSummarySchema.Type;
export const RewardGroupListSchema = Schema.Struct({
  records: Schema.Array(RewardGroupSummarySchema).check(
    Schema.isMaxLength(256),
  ),
  current: Schema.NullOr(Schema.Struct(identity)),
  canEdit: Schema.Boolean,
  limit: Schema.Literal(256),
  memberLimit: Schema.Literal(50),
  groupCount: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 0, maximum: 256 }),
  ),
});
export type RewardGroupList = typeof RewardGroupListSchema.Type;
export const RewardGroupGetSchema = Schema.Struct({ groupId: uuid });
export const RewardGroupSaveSchema = Schema.Struct({
  expected: Schema.NullOr(Schema.Struct({ groupId: uuid, revision })),
  expectedIdentity: Schema.Struct(identity),
  name: RewardGroupNameSchema,
  rewardIds: members,
}).check(
  Schema.makeFilter(
    (row) =>
      row.expectedIdentity.provider !== "kick" ||
      row.rewardIds.every(Schema.is(KickRewardIdSchema)) ||
      "Enter exact Kick reward ULIDs.",
  ),
);
export type RewardGroupSave = typeof RewardGroupSaveSchema.Type;
export const RewardGroupForgetSchema = Schema.Struct({
  groupId: uuid,
  expectedRevision: revision,
  confirmed: Schema.Literal(true),
});
export type RewardGroupForget = typeof RewardGroupForgetSchema.Type;
export function rewardGroupTargetSchema(draft: boolean) {
  return Schema.Union([
    Schema.Struct({
      type: Schema.Literal("id"),
      id: draft ? Schema.String.check(Schema.isMaxLength(100)) : uuid,
    }),
    Schema.Struct({
      type: Schema.Literal("name"),
      name: Schema.String.check(Schema.isMaxLength(2000)).check(
        Schema.makeFilter(
          (value) =>
            draft ||
            value.includes("{{") ||
            Schema.is(RewardGroupNameSchema)(value) ||
            "Enter an exact group name of 1–100 characters.",
        ),
      ),
    }),
  ]);
}
const common = {
  kind: Schema.Literals([
    "twitch-reward-group",
    "kick-reward-group",
    "twitch-power-up-group",
  ]),
  group_id: uuid,
  group_name: RewardGroupNameSchema,
  revision,
  account_id: identity.accountId,
  client_id: identity.clientId,
  action: Schema.Literals(["enabled", "paused"]),
};
const explicitTarget = Schema.Struct({
  reward_id: rewardId,
  desired: Schema.Boolean,
});
const toggleTarget = Schema.Struct({
  ...explicitTarget.fields,
  initial: Schema.Boolean,
}).check(
  Schema.makeFilter(
    (t) =>
      t.desired !== t.initial || "A toggle must invert the captured state.",
  ),
);
export const RewardGroupPlanSchema = Schema.Union([
  Schema.Struct({
    ...common,
    selection: Schema.Literal("explicit"),
    targets: Schema.Array(explicitTarget).check(
      Schema.isMinLength(1),
      Schema.isMaxLength(50),
    ),
  }),
  Schema.Struct({
    ...common,
    selection: Schema.Literal("toggle"),
    targets: Schema.Array(toggleTarget).check(
      Schema.isMinLength(1),
      Schema.isMaxLength(50),
    ),
  }),
]).check(
  Schema.makeFilter(
    (p) =>
      p.kind !== "kick-reward-group" ||
      p.targets.every((t) => Schema.is(KickRewardIdSchema)(t.reward_id)) ||
      "Enter exact Kick reward ULIDs.",
  ),
  Schema.makeFilter(
    (p) =>
      new Set(p.targets.map((t) => t.reward_id)).size === p.targets.length ||
      "Prepared group members must be unique.",
  ),
);
export type RewardGroupPlan = typeof RewardGroupPlanSchema.Type;
export type RewardGroupOperation = Extract<
  AutomationPlatformOperation,
  {
    type:
      | "reward-group-enabled"
      | "reward-group-paused"
      | "power-up-group-enabled"
      | "power-up-group-paused";
  }
>;
export const isRewardGroupOperation = (
  op: AutomationPlatformOperation,
): op is RewardGroupOperation =>
  op.type === "power-up-group-enabled" ||
  op.type === "power-up-group-paused" ||
  op.type === "reward-group-enabled" ||
  op.type === "reward-group-paused";
export const RewardGroupResultSchema = RewardBatchResultSchema;
export type RewardGroupResult = typeof RewardGroupResultSchema.Type;
export const rewardGroupResultCapacity = rewardBatchResultCapacity;
export const rewardGroupExample = rewardBatchExample;
