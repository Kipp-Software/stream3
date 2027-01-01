import { PlatformPreparationPlanSchema } from "../twitch/twitch-moderation-command";
import * as Schema from "effect/Schema";
import { ProviderSchema } from "../broadcast/live";
import { ObsPreparedPlanSchema } from "./automation-obs-prepared";
import { observedHistoryUserLimit } from "./audience-stats";
const id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512));
const epoch = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(100),
);
const count = (max: number) =>
  Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 0, maximum: max }),
  );
const time = count(Number.MAX_SAFE_INTEGER);
export const FirstWordsIdentitySchema = Schema.Struct({
  provider: ProviderSchema,
  accountId: id,
  expectedEpoch: epoch,
});
export type FirstWordsIdentity = typeof FirstWordsIdentitySchema.Type;
export const FirstWordsForgetSchema = Schema.Struct({
  ...FirstWordsIdentitySchema.fields,
  expectedRuleRevision: epoch,
});
export type FirstWordsForget = typeof FirstWordsForgetSchema.Type;
export const FirstWordsResetPlanSchema = Schema.Struct({
  kind: Schema.Literal("first-words-reset"),
  provider: ProviderSchema,
  account_id: id,
  expected_epoch: Schema.NullOr(epoch),
  issued_at: time,
});
export type FirstWordsResetPlan = typeof FirstWordsResetPlanSchema.Type;
const resetAfterHours = Schema.NullOr(
  Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 1, maximum: 720 }),
  ),
);
export const FirstWordsRuleSchema = Schema.Struct({
  provider: ProviderSchema,
  accountId: id,
  expectedRuleRevision: Schema.NullOr(epoch),
  resetAfterHours,
  confirmed: Schema.Literal(true),
});
export type FirstWordsRule = typeof FirstWordsRuleSchema.Type;
export const FirstWordsRuleReceiptSchema = Schema.Struct({
  configured: Schema.Literal(true),
  ruleRevision: epoch,
  resetAfterHours,
});
export type FirstWordsRuleReceipt = typeof FirstWordsRuleReceiptSchema.Type;
export const FirstWordsStartupSchema = Schema.Struct({
  reason: Schema.Literals([
    "clean-stop",
    "unclean-stop",
    "restore",
    "clock-backward",
    "no-marker",
  ]),
  resetCount: count(32),
  at: time,
});
export type FirstWordsStartup = typeof FirstWordsStartupSchema.Type;
export const FirstWordsStatusSchema = Schema.Struct({
  accounts: Schema.Array(
    Schema.Struct({
      provider: ProviderSchema,
      accountId: id,
      epoch,
      startedAt: time,
      viewerCount: count(observedHistoryUserLimit),
      connected: Schema.Boolean,
      ruleRevision: epoch,
      resetAfterHours,
    }),
  ).check(Schema.isMaxLength(32)),
  connectedAccounts: Schema.Array(
    Schema.Struct({ provider: ProviderSchema, accountId: id }),
  ).check(Schema.isMaxLength(3)),
  startup: Schema.NullOr(FirstWordsStartupSchema),
  accountCount: count(32),
  viewerCount: count(observedHistoryUserLimit),
  accountLimit: Schema.Literal(32),
  viewerLimit: Schema.Literal(observedHistoryUserLimit),
  error: Schema.NullOr(Schema.String.check(Schema.isMaxLength(2000))),
});
export type FirstWordsStatus = typeof FirstWordsStatusSchema.Type;
export const AutomationPreparedPlanSchema = Schema.Union([
  ObsPreparedPlanSchema,
  FirstWordsResetPlanSchema,
  PlatformPreparationPlanSchema,
]);
export type AutomationPreparedPlan = typeof AutomationPreparedPlanSchema.Type;
