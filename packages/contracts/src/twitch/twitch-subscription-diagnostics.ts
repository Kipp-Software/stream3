import * as Schema from "effect/Schema";

const text = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(512),
);
export const TwitchSubscriptionInventorySchema = Schema.Union([
  Schema.Struct({
    status: Schema.Literal("unavailable"),
    reason: Schema.Literals(["disconnected", "not-listening"]),
  }),
  Schema.Struct({
    status: Schema.Literal("ready"),
    observedAt: Schema.Number,
    sessionId: text,
    complete: Schema.Boolean,
    subscriptions: Schema.Array(
      Schema.Struct({
        id: text,
        type: text,
        status: text,
        transport: text,
        ownership: Schema.Literals([
          "current-session",
          "other-session",
          "other-transport",
          "unknown",
        ]),
      }),
    ).check(Schema.isMaxLength(200)),
  }),
]);
export type TwitchSubscriptionInventory =
  typeof TwitchSubscriptionInventorySchema.Type;
