import * as Schema from "effect/Schema";
const text = (max: number) => Schema.String.check(Schema.isMaxLength(max));
const id = text(512).check(Schema.isMinLength(1));
export const twitchBitsUseTypes = ["channel.bits.use"] as const;
export const TwitchBuiltInPowerUpKindSchema = Schema.Literals([
  "message_effect",
  "celebration",
  "gigantify_an_emote",
]);
export const TwitchBitsUseCommonSchema = Schema.Struct({
  broadcaster_user_id: id,
  broadcaster_user_login: text(100).check(Schema.isMinLength(1)),
  broadcaster_user_name: text(200).check(Schema.isMinLength(1)),
  type: Schema.Literals(["cheer", "power_up", "custom_power_up"]),
});
export const TwitchBuiltInPowerUpEventWireSchema = Schema.Struct({
  ...TwitchBitsUseCommonSchema.fields,
  type: Schema.Literal("power_up"),
  user_id: id,
  user_login: text(100).check(Schema.isMinLength(1)),
  user_name: text(120).check(Schema.isMinLength(1)),
  bits: Schema.Number.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
  ),
  message: Schema.optional(Schema.Struct({ text: text(2000) })),
  power_up: Schema.Struct({
    type: TwitchBuiltInPowerUpKindSchema,
    emote: Schema.optional(
      Schema.Struct({ id, name: text(200).check(Schema.isMinLength(1)) }),
    ),
    message_effect_id: Schema.optional(id),
  }),
});
export const TwitchPowerUpTriggerFilterSchema = Schema.Union([
  Schema.Struct({
    event: Schema.Literal("custom"),
    type: Schema.optional(Schema.Never),
  }),
  Schema.Struct({
    event: Schema.Literal("builtin"),
    type: Schema.optional(TwitchBuiltInPowerUpKindSchema),
  }),
]);
export type TwitchPowerUpTriggerFilter =
  typeof TwitchPowerUpTriggerFilterSchema.Type;
export function matchesTwitchPowerUpTrigger(
  filter: TwitchPowerUpTriggerFilter,
  fields: Record<string, unknown>,
) {
  return filter.event === "custom"
    ? fields.providerType === "channel.custom_power_up_redemption.add"
    : fields.providerType === "channel.bits.use" &&
        (filter.type === undefined || fields.level === filter.type);
}
export function twitchBuiltInPowerUpExample(
  type: typeof TwitchBuiltInPowerUpKindSchema.Type = "message_effect",
) {
  return {
    userId: "456",
    user_id: "456",
    name: "Alex",
    channel_id: "123",
    providerType: "channel.bits.use",
    level: type,
    powerUpType: type,
    quantity: 100,
    unit: "bits",
    bits: 100,
    ...(type === "message_effect"
      ? {
          message: "Great play!",
          userInput: "Great play!",
          messageEffectId: "effect-example",
        }
      : { emoteId: "emote-example", emoteName: "Kappa" }),
  };
}
