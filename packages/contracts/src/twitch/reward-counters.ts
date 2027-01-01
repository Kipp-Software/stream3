import { KickRewardIdSchema } from "../kick/kick-rewards";
import * as Schema from "effect/Schema";
export const RewardCounterProviderSchema = Schema.Literals([
  "twitch",
  "kick",
  "twitch-power-up",
]);
export type RewardCounterProvider = typeof RewardCounterProviderSchema.Type;
/** Counters and groups use separate resource namespaces on the same authenticated account. */
export function rewardAccountProvider(resource: RewardCounterProvider) {
  return resource === "twitch-power-up" ? "twitch" : resource;
}
export function rewardResource(operation: {
  provider: "twitch" | "kick";
  type: string;
}): RewardCounterProvider {
  return operation.type.startsWith("power-up-")
    ? "twitch-power-up"
    : operation.provider;
}
const uuid = Schema.String.check(Schema.isUUID());
const safe = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
const positive = safe.check(Schema.isGreaterThanOrEqualTo(1));
const accountId = Schema.String.check(Schema.isPattern(/^[1-9][0-9]{0,99}$/));
const rewardId = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(512),
);
export const TwitchRewardPolicySchema = Schema.Struct({
  subscriberOnly: Schema.Boolean,
  bypassQueue: Schema.Boolean,
});
export type TwitchRewardPolicy = typeof TwitchRewardPolicySchema.Type;
export const RewardCounterSchema = Schema.Struct({
  provider: RewardCounterProviderSchema,
  id: uuid,
  revision: positive,
  accountId,
  rewardId,
  persistTotal: Schema.Boolean,
  persistUsers: Schema.Boolean,
  twitchPolicy: Schema.optional(TwitchRewardPolicySchema),
  totalEpoch: positive,
  userEpoch: positive,
  total: safe,
  userCount: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 0, maximum: 10000 }),
  ),
}).check(
  Schema.makeFilter(
    (row) =>
      row.provider === "twitch" ||
      (row.twitchPolicy === undefined &&
        (row.provider !== "kick" ||
          Schema.is(KickRewardIdSchema)(row.rewardId))) ||
      "Use an exact Kick reward ULID. Subscriber and queue policies require a Twitch channel reward.",
  ),
);
export type RewardCounter = typeof RewardCounterSchema.Type;
export const RewardCounterListSchema = Schema.Struct({
  records: Schema.Array(RewardCounterSchema).check(Schema.isMaxLength(256)),
  current: Schema.NullOr(
    Schema.Struct({ provider: RewardCounterProviderSchema, accountId }),
  ),
  canEdit: Schema.Boolean,
  counterCount: safe.check(Schema.isLessThanOrEqualTo(256)),
  limit: Schema.Literal(256),
  userLimit: Schema.Literal(10000),
  userCount: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 0, maximum: 10000 }),
  ),
});
export type RewardCounterList = typeof RewardCounterListSchema.Type;
export const RewardCounterSaveSchema = Schema.Struct({
  expected: Schema.NullOr(
    Schema.Struct({ counterId: uuid, revision: positive }),
  ),
  expectedIdentity: Schema.Struct({
    provider: RewardCounterProviderSchema,
    accountId,
  }),
  rewardId,
  persistTotal: Schema.Boolean,
  persistUsers: Schema.Boolean,
  twitchPolicy: Schema.optional(TwitchRewardPolicySchema),
}).check(
  Schema.makeFilter(
    (row) =>
      row.expectedIdentity.provider === "twitch" ||
      (row.twitchPolicy === undefined &&
        (row.expectedIdentity.provider !== "kick" ||
          Schema.is(KickRewardIdSchema)(row.rewardId))) ||
      "Use an exact Kick reward ULID. Subscriber and queue policies require a Twitch channel reward.",
  ),
);
export type RewardCounterSave = typeof RewardCounterSaveSchema.Type;
export const RewardCounterForgetSchema = Schema.Struct({
  counterId: uuid,
  expectedRevision: positive,
  confirmed: Schema.Literal(true),
});
export type RewardCounterForget = typeof RewardCounterForgetSchema.Type;

export const rewardViewerPageSize = 40;
const rewardViewerCursor = Schema.String.check(
  Schema.isPattern(/^[0-9a-f-]{36}:[1-9][0-9]{0,15}:[1-9][0-9]{0,99}$/),
);
const viewer = { userId: accountId, userCounter: safe };
export const RewardCounterReadSchema = Schema.Struct({
  accountId,
  rewardId,
  counter: safe,
  userId: Schema.optional(viewer.userId),
  userCounter: Schema.optional(viewer.userCounter),
});
export const RewardViewerPageSchema = Schema.Struct({
  accountId,
  rewardId,
  counter: safe,
  viewers: Schema.Array(Schema.Struct(viewer)).check(
    Schema.isMaxLength(rewardViewerPageSize),
  ),
  nextCursor: Schema.NullOr(rewardViewerCursor),
});
export const RewardViewerResetResultSchema = Schema.Struct({
  reset: Schema.Literal(true),
  userId: accountId,
  cleared: safe,
});
export const RewardStorageSchema = Schema.Literals([
  "saved",
  "session",
  "both",
]);
const viewerResetFields = {
  storage: Schema.optional(RewardStorageSchema),
  kind: Schema.Literal("twitch-reward-viewer-reset"),
  account_id: accountId,
  user_id: accountId,
  targets: Schema.Array(
    Schema.Struct({ counterId: uuid, epoch: positive, count: safe }),
  ).check(Schema.isMaxLength(256)),
};
export const RewardViewerResetPlanSchema = Schema.Union([
  Schema.Struct({
    ...viewerResetFields,
    scope: Schema.Literal("reward"),
    reward_id: rewardId,
  }),
  Schema.Struct({
    ...viewerResetFields,
    scope: Schema.Literal("all"),
    reward_id: Schema.optional(Schema.Never),
  }),
]);
export type RewardViewerResetPlan = typeof RewardViewerResetPlanSchema.Type;
export const rewardViewerExample = { userId: "456", userCounter: 2 };
export const rewardCounterExample = {
  accountId: "123",
  rewardId: "hydrate",
  counter: 3,
};
