import * as Schema from "effect/Schema";

export const observationQueueLimit = 256;
const time = Schema.Number.check(
  Schema.isInt(),
  Schema.isLessThanOrEqualTo(Number.MAX_SAFE_INTEGER),
  Schema.isGreaterThanOrEqualTo(0),
);
export const gapIdentity = {
  id: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100)),
  since: time,
};
export const observationGapReasons = [
  "overload",
  "expired",
  "invalid",
  "restart",
] as const;
const retained = {
  queued: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 0, maximum: observationQueueLimit }),
  ),
  pending: Schema.Boolean,
};
const retrying = {
  status: Schema.Literal("retrying"),
  nextRetryAt: time,
};
export function observationIntakeSchema<G extends Schema.Top>(gap: G) {
  return Schema.Union([
    Schema.Struct({ status: Schema.Literal("ready"), ...retained }),
    Schema.Struct({ ...retrying, ...retained }),
    Schema.Struct({
      status: Schema.Literal("paused"),
      ...retained,
      gap,
      drain: Schema.Union([
        Schema.Struct({ status: Schema.Literal("idle") }),
        Schema.Struct({ status: Schema.Literal("working") }),
        Schema.Struct(retrying),
      ]),
    }),
  ]);
}
