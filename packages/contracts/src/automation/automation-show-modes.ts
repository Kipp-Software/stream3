import * as Schema from "effect/Schema";
import type { AutomationInput } from "./automation";
const id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100));
export const AutomationShowModeSchema = Schema.Struct({
  id,
  name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(64)),
  actionIds: Schema.Array(id).check(Schema.isMaxLength(100)),
});
export const AutomationShowModesSchema = Schema.Struct({
  revision: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  modes: Schema.Array(AutomationShowModeSchema).check(Schema.isMaxLength(32)),
  active: Schema.Union([
    Schema.Struct({ type: Schema.Literal("none") }),
    Schema.Struct({ type: Schema.Literal("mode"), id }),
  ]),
});
export const AutomationShowModeChangeSchema = Schema.Struct({
  expectedRevision: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  change: Schema.Union([
    Schema.Struct({
      type: Schema.Literal("save"),
      mode: AutomationShowModeSchema,
    }),
    Schema.Struct({ type: Schema.Literal("remove"), id }),
    Schema.Struct({ type: Schema.Literal("activate"), id }),
    Schema.Struct({ type: Schema.Literal("clear") }),
  ]),
});
export type AutomationShowModes = Schema.Schema.Type<
  typeof AutomationShowModesSchema
>;
export type AutomationShowModeChange = Schema.Schema.Type<
  typeof AutomationShowModeChangeSchema
>;
export const emptyAutomationShowModes = (): AutomationShowModes => ({
  revision: 0,
  modes: [],
  active: { type: "none" },
});
/** Audience events exclude local OBS/value triggers and timed/manual operator controls. */
export function suspendedByShowMode(
  state: AutomationShowModes,
  actionId: string,
  input: AutomationInput,
): string | undefined {
  if (
    input.type !== "chat" &&
    (input.type !== "event" ||
      input.source === "obs" ||
      input.event === "automation.value")
  )
    return;
  if (state.active.type !== "mode") return;
  const id = state.active.id;
  const mode = state.modes.find((mode) => mode.id === id);
  return mode?.actionIds.includes(actionId) ? mode.name : undefined;
}
