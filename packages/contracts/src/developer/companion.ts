import * as Schema from "effect/Schema";

const id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100));
const counter = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

/** Author-facing writer IDs are replaced by installed action IDs at pairing. */
export const CompanionFeedsSchema = Schema.Array(
  Schema.Struct({
    name: id.check(Schema.isPattern(/^[a-z][a-z0-9_-]*$/)),
    scope: Schema.Literals(["global", "temporary:global"]),
    key: Schema.String.check(Schema.isPattern(/^[a-z0-9_]{1,60}$/)),
    actionIds: Schema.Array(id).check(
      Schema.isMinLength(1),
      Schema.isMaxLength(64),
      Schema.makeFilter(
        (ids) => new Set(ids).size === ids.length || "Duplicate feed action",
      ),
    ),
    read: Schema.optional(Schema.Boolean),
    observe: Schema.optional(Schema.Boolean),
    delivery: Schema.optional(
      Schema.Struct({
        ttlSeconds: Schema.Int.check(
          Schema.isBetween({ minimum: 5, maximum: 86400 }),
        ),
      }),
    ),
  }).check(
    Schema.makeFilter((feed) => {
      if (feed.delivery && feed.scope !== "global")
        return "Only saved global commands may enter durable delivery";
      return (
        !!(feed.read || feed.observe || feed.delivery) ||
        "Choose read, observe or delivery access for each companion feed"
      );
    }),
  ),
).check(
  Schema.isMaxLength(16),
  Schema.makeFilter(
    (feeds) =>
      (new Set(feeds.map((f) => f.name)).size === feeds.length &&
        new Set(feeds.map((f) => f.scope + ":" + f.key)).size ===
          feeds.length) ||
      "Each companion feed must have a unique name and scoped key",
  ),
);

export const CompanionBindingSchema = Schema.Struct({
  installationId: id,
  feeds: CompanionFeedsSchema,
});

export const CompanionStatusSchema = Schema.Struct({
  lastSeenAt: Schema.NullOr(counter),
  testRequestedAt: Schema.NullOr(counter),
  testPassedAt: Schema.NullOr(counter),
  backlog: counter,
  headAttempt: counter,
  headExpiresAt: Schema.NullOr(counter),
  acknowledged: counter,
  expired: counter,
  exhausted: counter,
});
