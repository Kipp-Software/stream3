import * as Schema from "effect/Schema";

const rgbaPattern = /^#[0-9a-fA-F]{8}$/;
const referencePattern = /^\{\{\s*[\w.]+\s*\}\}$/;
export function automationObsColorSchema(draft: boolean) {
  return Schema.Union([
    Schema.Struct({
      mode: Schema.Literal("fixed"),
      rgba: Schema.String.check(
        Schema.isMaxLength(2000),
        Schema.makeFilter(
          (value) =>
            draft ||
            rgbaPattern.test(value) ||
            referencePattern.test(value) ||
            "Use an eight-digit #RRGGBBAA color or a whole reference.",
        ),
      ),
    }),
    Schema.Struct({ mode: Schema.Literal("random") }),
  ]);
}
export type AutomationObsColor = Schema.Schema.Type<
  ReturnType<typeof automationObsColorSchema>
>;
/** The runner supplies its pinned draw; adapters receive only a resolved fixed color. */
export function resolveObsColor(
  operation: {
    type: "color-source";
    scene: string;
    name: string;
    color: AutomationObsColor;
  },
  draw: number,
): {
  type: "color-source";
  scene: string;
  name: string;
  color: { mode: "fixed"; rgba: string };
} {
  let rgba: string;
  if (operation.color.mode === "random") {
    if (!Number.isFinite(draw) || draw < 0 || draw >= 1)
      throw new Error("Invalid pinned color draw.");
    rgba = `#${Math.floor(draw * 0x1000000)
      .toString(16)
      .padStart(6, "0")}FF`;
  } else {
    rgba = operation.color.rgba;
    if (!rgbaPattern.test(rgba))
      throw new Error("Use an eight-digit #RRGGBBAA color.");
  }
  return { ...operation, color: { mode: "fixed", rgba: rgba.toUpperCase() } };
}
