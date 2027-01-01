import { StreamDeckPollOutputSchema } from "./automation-elgato-stream-deck";
import * as Schema from "effect/Schema";

const id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100));
export const AutomationControlSchema = Schema.Struct({
  id,
  name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(80)),
  actionIds: Schema.mutable(Schema.Array(id)).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(100),
  ),
  createdAt: Schema.Number,
});
export const AutomationHotkeySchema = Schema.Struct({
  automationId: id,
  accelerator: Schema.String.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(100),
  ),
});
export type AutomationControl = Schema.Schema.Type<
  typeof AutomationControlSchema
>;
export type AutomationHotkey = Schema.Schema.Type<
  typeof AutomationHotkeySchema
>;

/** Shared host and external-controller response boundary. Keep this independent
 * of the full protocol registry so packaged controllers need only these schemas. */
export const ControlOutputs = {
  "/api/controls/stream-deck/poll": StreamDeckPollOutputSchema,
  "/api/controls/stream-deck/close": Schema.Struct({
    ok: Schema.Literal(true),
  }),
  "/api/controls/actions": Schema.Struct({
    actions: Schema.mutable(
      Schema.Array(
        Schema.Struct({
          id: Schema.String,
          name: Schema.String,
          enabled: Schema.Boolean,
        }),
      ),
    ),
  }),
  "/api/controls/invoke": Schema.Struct({
    runId: Schema.NullOr(Schema.String),
  }),
  "/api/controls/status": Schema.Struct({
    id: Schema.String,
    status: Schema.String,
    error: Schema.NullOr(Schema.String),
  }),
};
export type ControlPath = keyof typeof ControlOutputs;
export function decodeControlOutput<P extends ControlPath>(
  path: P,
  value: unknown,
) {
  return Schema.decodeUnknownSync(
    ControlOutputs[path] as Schema.ConstraintDecoder<unknown, never>,
  )(value) as Schema.Schema.Type<(typeof ControlOutputs)[P]>;
}
