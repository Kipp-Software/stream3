import * as Schema from "effect/Schema";
import type { ScriptArtifact, ScriptResult } from "@stream3/contracts";
import type { Workflow } from "@stream3/workflows";
import {
  AutomationRuntimeFieldsSchema,
  CompanionOriginSchema,
} from "@stream3/contracts/automation-value";
import { scriptLimits } from "@stream3/contracts/automation-script-limits";

const sequence = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 1, maximum: scriptLimits.calls }),
);
export const ScriptWorkerStartSchema = Schema.Struct({
  type: Schema.Literal("start"),
  code: Schema.String.check(Schema.isMaxLength(scriptLimits.artifact)),
  context: Schema.Struct({
    trigger: Schema.Struct({
      type: Schema.Literals(["manual", "chat", "timer", "event"]),
      source: Schema.String.check(Schema.isMaxLength(100)),
      event: Schema.String.check(Schema.isMaxLength(120)),
    }),
    deliveryId: Schema.optional(Schema.String.check(Schema.isMaxLength(64))),
    companion: Schema.optional(CompanionOriginSchema),
    input: AutomationRuntimeFieldsSchema,
    arguments: AutomationRuntimeFieldsSchema,
    locals: AutomationRuntimeFieldsSchema,
    results: AutomationRuntimeFieldsSchema,
  }),
});
export const ScriptWorkerReplySchema = Schema.Struct({
  type: Schema.Literal("reply"),
  sequence,
  json: Schema.String,
});
export const ScriptWorkerMessageSchema = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("call"),
    sequence,
    json: Schema.String,
  }),
  Schema.Struct({ type: Schema.Literal("done"), json: Schema.String }),
  Schema.Struct({
    type: Schema.Literal("error"),
    message: Schema.String.check(
      Schema.isMaxLength(scriptLimits.errorCharacters),
    ),
  }),
]);
export type ScriptWorkerStart = typeof ScriptWorkerStartSchema.Type;
export type ScriptExecutor = (
  artifact: ScriptArtifact,
  context: ScriptWorkerStart["context"],
  signal: AbortSignal,
  broker: (input: unknown, sequence: number) => Workflow<unknown>,
) => Workflow<ScriptResult>;
export type ScriptWorkerReply = typeof ScriptWorkerReplySchema.Type;
export type ScriptWorkerMessage = typeof ScriptWorkerMessageSchema.Type;
/** Bound the complete serialized envelope, including escaped nested JSON. */
export function assertScriptMessageSize(value: unknown): void {
  const encoded = JSON.stringify(value);
  if (
    typeof encoded !== "string" ||
    Buffer.byteLength(encoded) > scriptLimits.messageBytes
  )
    throw new Error("Script message exceeds 256 KB");
}
