import * as Schema from "effect/Schema";
import { AudienceHistorySchema, AudienceStatsSchema } from "./audience-stats";
import {
  CurrencyDefinitionSchema,
  loyaltyOperations,
  loyaltyCatalog,
} from "./loyalty";

// Studio-only APIs. No provider access tokens or full rosters cross this boundary.
const { platform, accountId, userId, appId, currency, transactionId } =
  loyaltyOperations["currency-spend"].fields;
const cursor = Schema.Int.check(Schema.isGreaterThan(0));
const channel = { platform, accountId };
const viewer = { ...channel, userId };
const target = { appId, currency };
const wallet = { ...viewer, ...target };
const balance = loyaltyCatalog["currency-get"].output.fields.balance;
export const AudiencePageSchema = Schema.Struct({
  ...channel,
  cursor: Schema.optional(cursor),
});
export const AudienceViewerSchema = Schema.Struct({
  ...viewer,
  cursor: Schema.optional(cursor),
});
export const OwnerWalletSchema = Schema.Struct(wallet);
export const AudienceDashboardSchema = Schema.Struct({
  status: Schema.Struct({
    enabled: Schema.Boolean,
    streamId: Schema.NullOr(Schema.String),
    lastSampleAt: Schema.NullOr(Schema.Int),
    lastError: Schema.NullOr(Schema.String),
  }),
  currencies: Schema.Array(
    Schema.Struct({
      appId,
      definition: CurrencyDefinitionSchema,
      enabled: Schema.Boolean,
      enrolled: Schema.Boolean,
    }),
  ),
  members: Schema.Array(
    Schema.Struct({ userId, name: Schema.NullOr(Schema.String) }),
  ).check(Schema.isMaxLength(25)),
  nextCursor: Schema.NullOr(cursor),
});
export const AudienceViewerDetailSchema = Schema.Struct({
  stats: AudienceStatsSchema,
  history: AudienceHistorySchema,
});
export const OwnerBalanceSchema = Schema.Struct({
  balance,
  receipts: Schema.Array(
    Schema.Struct({
      transactionId,
      pending: Schema.Boolean,
      amount: Schema.Int,
      at: Schema.Int,
      status: Schema.Literals(["redeemed", "refunded"]),
    }),
  ).check(Schema.isMaxLength(20)),
});
export const AudienceCommandSchema = Schema.Struct({
  id: Schema.String.check(Schema.isUUID()),
  issuedAt: Schema.Int,
  action: Schema.Union([
    Schema.Struct({
      kind: Schema.Literal("tracking"),
      ...channel,
      enabled: Schema.Boolean,
    }),
    Schema.Struct({
      kind: Schema.Literal("currency"),
      ...channel,
      ...target,
      enabled: Schema.Boolean,
      expectedDefinition: CurrencyDefinitionSchema,
    }),
    Schema.Struct({
      kind: Schema.Literal("adjust"),
      ...wallet,
      delta: Schema.Int.check(
        Schema.isBetween({ minimum: -1000000000, maximum: 1000000000 }),
        Schema.makeFilter((value) => value !== 0),
      ),
      expectedBalance: balance,
    }),
    Schema.Struct({
      kind: Schema.Literal("refund"),
      ...wallet,
      transactionId,
      expectedPending: Schema.Boolean,
      expectedAmount: loyaltyOperations["currency-spend"].fields.amount,
    }),
  ]),
});
