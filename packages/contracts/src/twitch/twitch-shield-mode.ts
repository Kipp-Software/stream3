import * as Schema from "effect/Schema";
const text = (max: number) => Schema.String.check(Schema.isMaxLength(max));
/** Provider timestamps stay RFC3339; an empty value means never activated. */
export const TwitchShieldModeResultSchema = Schema.Struct({
  is_active: Schema.Boolean,
  moderatorId: text(100),
  moderatorLogin: text(100),
  moderatorName: text(100),
  lastActivatedAt: text(100),
});
export const TwitchShieldModePlanSchema = Schema.Struct({
  kind: Schema.Literal("twitch-shield-mode"),
  account_id: text(100).check(Schema.isMinLength(1)),
  initial: Schema.Boolean,
  desired: Schema.Boolean,
  write_needed: Schema.Boolean,
}).check(
  Schema.makeFilter(
    (plan) =>
      plan.write_needed === (plan.initial !== plan.desired) ||
      "Shield Mode write decision must match the captured state.",
  ),
);
export type TwitchShieldModePlan = typeof TwitchShieldModePlanSchema.Type;
export const twitchShieldModeExample = {
  is_active: false,
  moderatorId: "",
  moderatorLogin: "",
  moderatorName: "",
  lastActivatedAt: "",
};
export const twitchShieldModeCapacity = {
  is_active: false,
  moderatorId: "\u0000".repeat(100),
  moderatorLogin: "\u0000".repeat(100),
  moderatorName: "\u0000".repeat(100),
  lastActivatedAt: "\u0000".repeat(100),
};
