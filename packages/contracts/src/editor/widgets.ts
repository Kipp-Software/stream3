import * as Schema from "effect/Schema";

const whole = (minimum: number, maximum: number) =>
  Schema.Int.check(Schema.isBetween({ minimum, maximum }));
export const widgetLimits = {
  count: 999999999,
  step: 10000,
  minutes: 10080,
  bonus: 3600,
} as const;
export const SupportersSchema = Schema.Struct({
  display: Schema.Literals(["latest", "recent"]),
  account: Schema.optional(
    Schema.Struct({
      provider: Schema.Literals(["twitch", "youtube", "kick"]),
      id: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
    }),
  ),
});
export const CounterSchema = Schema.Struct({
  initial: whole(-widgetLimits.count, widgetLimits.count),
  step: whole(1, widgetLimits.step),
});
export const TimerSchema = Schema.Struct({
  minutes: whole(1, widgetLimits.minutes),
  perSubscription: whole(0, widgetLimits.bonus),
});

const SupporterRowSchema = Schema.Struct({
  name: Schema.String,
  action: Schema.String,
});
export type SupporterRow = typeof SupporterRowSchema.Type;
const CounterValue = Schema.Struct({
  kind: Schema.Literal("counter"),
  value: Schema.Int,
});
const TimerValue = Schema.Struct({
  kind: Schema.Literal("timer"),
  clock: Schema.Union([
    Schema.Struct({
      status: Schema.Literal("paused"),
      remainingMs: Schema.Int,
    }),
    Schema.Struct({ status: Schema.Literal("running"), endsAt: Schema.Int }),
  ]),
});
export const WidgetValueSchema = Schema.Union([
  CounterValue,
  TimerValue,
  Schema.Struct({
    kind: Schema.Literal("supporters"),
    rows: Schema.Array(SupporterRowSchema).check(Schema.isMaxLength(5)),
  }),
]);
export type WidgetValue = typeof WidgetValueSchema.Type;
export type TimerClock = (typeof TimerValue.Type)["clock"];

export const WidgetTargetSchema = Schema.Struct({
  overlayId: Schema.String,
  layerId: Schema.String,
  generation: Schema.Int,
  revision: Schema.Int,
});
export const WidgetCommandSchema = Schema.Struct({
  ...WidgetTargetSchema.fields,
  action: Schema.Literals([
    "increment",
    "decrement",
    "reset",
    "start",
    "pause",
    "addMinute",
  ]),
});
export type WidgetCommand = typeof WidgetCommandSchema.Type;
export const WidgetControlSchema = Schema.Struct({
  ...WidgetTargetSchema.fields,
  overlayName: Schema.String,
  layerName: Schema.String,
  label: Schema.String,
  control: Schema.Union([
    Schema.Struct({ ...CounterValue.fields, ...CounterSchema.fields }),
    Schema.Struct({ ...TimerValue.fields, ...TimerSchema.fields }),
  ]),
});
export type WidgetControl = typeof WidgetControlSchema.Type;
export function remainingMs(clock: TimerClock, now: number) {
  return clock.status === "paused"
    ? clock.remainingMs
    : Math.max(0, clock.endsAt - now);
}
export function formatCountdown(ms: number) {
  const seconds = Math.ceil(Math.max(0, ms) / 1000);
  return [
    Math.floor(seconds / 3600),
    Math.floor(seconds / 60) % 60,
    seconds % 60,
  ]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
}
