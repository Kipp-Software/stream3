import * as Schema from "effect/Schema";
export const CoreKeyboardPressSchema = Schema.Struct({
  type: Schema.Literal("keyboard-press"),
  key: Schema.String.check(Schema.isMaxLength(40)),
  modifiers: Schema.Array(
    Schema.Literals(["Ctrl", "Alt", "Shift", "Meta"]),
  ).check(Schema.isMaxLength(4)),
});
export type CoreKeyboardPress = typeof CoreKeyboardPressSchema.Type;
export const coreInputConfigurationFields = {
  keyboard: Schema.optional(Schema.Boolean),
  mouse: Schema.optional(Schema.Boolean),
};
