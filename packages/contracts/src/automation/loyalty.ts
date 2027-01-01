import * as Schema from "effect/Schema";
import { AudienceStatsSchema, AudienceHistorySchema } from "./audience-stats";

const identifier = Schema.String.check(
  Schema.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,99}$/u),
);
const text = (length: number) =>
  Schema.String.check(
    Schema.isBetweenLength(1, length),
    Schema.makeFilter((v) => v.trim() === v && !/[\p{Cc}]/u.test(v)),
  );
const count = (max: number) =>
  Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: max }));
const platform = Schema.Literals(["twitch", "youtube", "kick"]);
const points = count(1000000000);
export const CurrencyDefinitionSchema = Schema.Struct({
  id: identifier,
  name: text(100),
  platform,
  accountSetting: identifier,
  enrollment: Schema.Literals(["from-activation", "include-history"]),
  deliveryKey: Schema.optional(identifier),
  earn: Schema.Array(
    Schema.Union([
      Schema.Struct({
        type: Schema.Literal("watch-time"),
        minutes: count(1440),
        points,
      }),
      Schema.Struct({
        type: Schema.Literal("chat"),
        cooldownMinutes: count(1440),
        points,
        liveOnly: Schema.Boolean,
        excludeCommands: Schema.Boolean,
      }),
    ]),
  ).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(2),
    Schema.makeFilter(
      (r) =>
        new Set(r.map((x) => x.type)).size === r.length ||
        "Choose each earning policy only once.",
    ),
  ),
}).check(
  Schema.makeFilter((currency) => {
    const watch = currency.earn.some((policy) => policy.type === "watch-time");
    if (watch && currency.platform !== "twitch")
      return "Watch time requires Twitch audience observations.";
    if (!watch && currency.enrollment === "include-history")
      return "Only watch time can credit earlier activity.";
    return true;
  }),
);
export type CurrencyDefinition = typeof CurrencyDefinitionSchema.Type;
export const CurrencyDefinitionsSchema = Schema.Array(
  CurrencyDefinitionSchema,
).check(
  Schema.isMaxLength(16),
  Schema.makeFilter((list) => {
    const keys = list.flatMap((x) => (x.deliveryKey ? [x.deliveryKey] : []));
    return (
      (new Set(list.map((x) => x.id)).size === list.length &&
        new Set(keys).size === keys.length) ||
      "Currencies must use unique IDs and delivery keys."
    );
  }),
);
const viewer = { platform, accountId: text(200), userId: text(200) };
const wallet = { ...viewer, appId: text(80), currency: identifier };
export const loyaltyOperations = {
  "audience-stats": Schema.Struct({
    type: Schema.Literal("audience-stats"),
    ...viewer,
  }),
  "audience-history": Schema.Struct({
    type: Schema.Literal("audience-history"),
    ...viewer,
    cursor: Schema.optional(count(Number.MAX_SAFE_INTEGER)),
    limit: Schema.optional(count(20)),
  }),
  "currency-get": Schema.Struct({
    type: Schema.Literal("currency-get"),
    ...wallet,
  }),
  "currency-spend": Schema.Struct({
    type: Schema.Literal("currency-spend"),
    ...wallet,
    amount: points,
    transactionId: text(512),
    delivery: Schema.optional(Schema.Struct({ name: text(200) })),
  }),
};
const policy = { effect: "read", retry: "safe" } as const;
const balance = Schema.Int.check(
  Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
);
export const loyaltyCatalog = {
  "audience-stats": { output: AudienceStatsSchema, policy },
  "audience-history": { output: AudienceHistorySchema, policy },
  "currency-get": { output: Schema.Struct({ balance }), policy },
  "currency-spend": {
    output: Schema.Struct({
      balance,
      status: Schema.Literals(["redeemed", "insufficient", "refunded"]),
      replayed: Schema.Boolean,
    }),
    policy: { effect: "write", retry: "never" } as const,
  },
};
